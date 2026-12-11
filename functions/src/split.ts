import { onDocumentUpdated } from "firebase-functions/v2/firestore";
import {
  DocumentReference,
  FieldPath,
  FieldValue,
  Firestore,
  getFirestore,
  Timestamp,
} from "firebase-admin/firestore";
import { inbox } from "./friends";
import { PAYMENT } from "./ledgerAggregate";
import { recomputeMonth } from "./ledgerMonths";
import { reportError, withSentry } from "./sentry";
import {
  claimBackfill,
  earlierDay,
  finishBackfill,
  needsStamp,
  resolveSplit,
  SplitEntry,
  splitLogOf,
  SplitNet,
  SplitChange,
  splitChangeKind,
  splitScopeChanged,
  SplitSettings,
  sumSplitNets,
} from "./splitPlan";
import { paymentNotice } from "./paymentNoticePlan";
import { blockersAmong } from "./blocks";

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Months rebuilt at once after a split change: each reads that month's entries. */
const RECOMPUTE_BATCH = 6;

/**
 * Bring ledgers/{id}/balances/current up to date with the given months' summaries (or
 * every month, "all"). The doc keeps each month's splitNet in `byMonth` and their sum in
 * `net`, so a write to one month reads two docs, not the whole history.
 *
 * The month docs are read inside the transaction, never passed in: of two triggers that
 * recompute the same month, whichever commits here last reads the newest summary.
 */
export const syncBalances = async (
  db: Firestore,
  ledgerRef: DocumentReference,
  months: ReadonlyArray<string> | "all",
): Promise<void> => {
  const balanceRef = ledgerRef.collection("balances").doc("current");
  const monthsRef = ledgerRef.collection("months");
  await db.runTransaction(async (tx) => {
    const current = await tx.get(balanceRef);
    const byMonth: { [month: string]: SplitNet } =
      months === "all" ? {} : { ...((current.get("byMonth") ?? {}) as { [m: string]: SplitNet }) };
    const snaps =
      months === "all"
        ? (await tx.get(monthsRef)).docs
        : months.length
          ? await tx.getAll(...months.filter((m) => MONTH_RE.test(m)).map((m) => monthsRef.doc(m)))
          : [];
    for (const snap of snaps) {
      const net = snap.exists ? (snap.get("splitNet") as SplitNet | undefined) : undefined;
      if (net && Object.keys(net).length) byMonth[snap.id] = net;
      else delete byMonth[snap.id];
    }
    tx.set(balanceRef, {
      byMonth,
      net: sumSplitNets(Object.values(byMonth)),
      computedAt: FieldValue.serverTimestamp(),
    });
  });
};

/** Whether a ledger doc has split costs set up (on now, or once). */
export const hasSplit = (ledger: { split?: unknown } | undefined): boolean =>
  !!ledger?.split && typeof ledger.split === "object";

/**
 * Stamp the log's default split on one entry, if it still needs one: the entry and the
 * ledger are read in a transaction, so the stamp uses the settings as they are when it
 * lands, and an edit meanwhile retries it rather than losing it. Returns whether it
 * stamped. The stamp's own trigger skips itself (isStampOnly).
 */
export const stampEntry = (
  db: Firestore,
  ledgerRef: DocumentReference,
  entryRef: DocumentReference,
): Promise<boolean> =>
  db.runTransaction(async (tx) => {
    const [ledger, entry] = await Promise.all([tx.get(ledgerRef), tx.get(entryRef)]);
    if (!ledger.exists || !entry.exists || ledger.get("deleting") === true) return false;
    const log = splitLogOf(ledger.data());
    const data = entry.data() as SplitEntry;
    if (!needsStamp(log, data)) return false;
    tx.update(entryRef, { split: resolveSplit(log, data) });
    return true;
  });

/**
 * Stamp the log's default split on every expense from `since` on that has none, so
 * entries logged before splitting was turned on keep the proportions it started with.
 * Each write is conditional on the entry being unchanged since it was read; one edited
 * meanwhile goes through the entry trigger, which stamps it there.
 */
const stampEntries = async (
  db: Firestore,
  ledgerRef: DocumentReference,
  ledger: { split?: unknown; memberUids?: unknown; people?: unknown },
  changedAt: Timestamp | undefined,
): Promise<number> => {
  const log = splitLogOf(ledger);
  const since = log.split?.since;
  if (!log.split?.on || typeof since !== "string") return 0;
  const snap = await ledgerRef.collection("entries").where("date", ">=", since).get();
  // Gentle on Firestore: a long log's backfill shouldn't crowd out everything else.
  const writer = db.bulkWriter({ throttling: { initialOpsPerSecond: 50, maxOpsPerSecond: 200 } });
  writer.onWriteError(() => false);
  let stamped = 0;
  for (const doc of snap.docs) {
    // Only entries that existed when the settings changed: one logged since is stamped by
    // its own trigger, with the settings as they are then (PR #418 review).
    if (changedAt && doc.createTime.toMillis() > changedAt.toMillis()) continue;
    const entry = doc.data() as SplitEntry;
    if (!needsStamp(log, entry)) continue;
    stamped++;
    writer
      .update(doc.ref, { split: resolveSplit(log, entry) }, { lastUpdateTime: doc.updateTime })
      .catch(() => undefined);
  }
  await writer.close();
  return stamped;
};

/**
 * Tell the log's other members that someone changed how it splits costs. `updatedBy` is
 * the writer's uid (the rules check it). Members are looked up by uid in users/, never
 * through the ledger's member refs.
 *
 * Each change is a new notification, so it's pushed (sendPushOnNotification runs on
 * create; overwriting one fixed doc pushed only the first change: PR #419 review), and
 * the earlier ones about this log go, so the inbox keeps one per log.
 */
const notifySplitChanged = async (
  db: Firestore,
  ledgerId: string,
  ledger: FirebaseFirestore.DocumentData,
  change: SplitChange,
): Promise<void> => {
  const actorUid = (ledger.split as { updatedBy?: unknown } | undefined)?.updatedBy;
  const memberUids = Array.isArray(ledger.memberUids) ? (ledger.memberUids as string[]) : [];
  const others = memberUids.filter((uid) => uid !== actorUid);
  if (!others.length || typeof actorUid !== "string") return;
  const users = await usersByUid(db, [actorUid, ...others]);
  const actor = users.find((u) => u.get("userId") === actorUid);
  const batch = db.batch();
  for (const user of users) {
    if (user.get("userId") === actorUid) continue;
    const box = inbox(db, user.id);
    // By log only, then type here: no composite index for one more inbox query.
    const earlier = await box.where("groupId", "==", ledgerId).get();
    for (const doc of earlier.docs) {
      if (doc.get("type") === "split_changed") batch.delete(doc.ref);
    }
    batch.set(box.doc(), {
      type: "split_changed",
      logKind: "ledger",
      groupId: ledgerId,
      groupName: typeof ledger.title === "string" ? ledger.title : "",
      actorName: (actor?.get("displayName") as string | undefined) ?? "someone",
      change,
      createdAt: FieldValue.serverTimestamp(),
      readAt: null,
    });
  }
  await batch.commit();
};

export const usersByUid = async (db: Firestore, uids: ReadonlyArray<string>) => {
  const unique = [...new Set(uids)];
  const found: FirebaseFirestore.QueryDocumentSnapshot[] = [];
  for (let i = 0; i < unique.length; i += 30) {
    const snap = await db
      .collection("users")
      .where("userId", "in", unique.slice(i, i + 30))
      .get();
    found.push(...snap.docs);
  }
  return found;
};

/**
 * Tell the other side of a new payment (split costs) about it, when they're a member:
 * "Sam paid you ¥ 4,100", or "Sam recorded a payment from you". One per payment, under
 * its id, so a retried trigger doesn't send it twice. The name is the author's own
 * display name, not the entry's authorName (the client sets that, and the rules don't
 * check it), and nobody hears from someone they've blocked (PR #423 review).
 */
export const notifyPayment = async (
  db: Firestore,
  ledgerId: string,
  ledger: FirebaseFirestore.DocumentData,
  entryId: string,
  entry: {
    kind?: unknown;
    from?: unknown;
    to?: unknown;
    authorUid?: unknown;
    [k: string]: unknown;
  },
): Promise<void> => {
  const memberUids = Array.isArray(ledger.memberUids) ? (ledger.memberUids as string[]) : [];
  const notice = paymentNotice(entry, memberUids);
  if (!notice) return;
  const authorUid = entry.authorUid as string;
  const users = await usersByUid(db, [notice.recipientUid, authorUid]);
  const user = users.find((u) => u.get("userId") === notice.recipientUid);
  const actor = users.find((u) => u.get("userId") === authorUid);
  if (!user) return;
  if (actor && (await blockersAmong(db, actor.id, [user.id])).size) return;
  const actorName = actor?.get("displayName");
  await inbox(db, user.id)
    .doc(`payment_${entryId}`)
    .create({
      type: "payment_recorded",
      logKind: "ledger",
      groupId: ledgerId,
      groupName: typeof ledger.title === "string" ? ledger.title : "",
      actorName: typeof actorName === "string" && actorName ? actorName : "someone",
      direction: notice.direction,
      amount: typeof entry.amount === "number" ? entry.amount : 0,
      currency: typeof entry.currency === "string" ? entry.currency : "",
      entryId,
      createdAt: FieldValue.serverTimestamp(),
      readAt: null,
    })
    // Already there: an earlier run of this trigger sent it.
    .catch((error: { code?: number }) => {
      if (error?.code !== 6) throw error;
    });
};

/**
 * Bring a log's split up to date with its settings as they are now (read live, so a
 * rerun for changes that arrived meanwhile uses the latest): stamp the expenses that now
 * count, then rebuild every month from `from` (null: all), and any month holding a
 * payment, then the balances.
 */
const backfill = async (
  db: Firestore,
  ledgerRef: DocumentReference,
  from: string | null,
): Promise<void> => {
  const ledger = await ledgerRef.get();
  if (!ledger.exists || ledger.get("deleting") === true) return;
  try {
    await stampEntries(db, ledgerRef, ledger.data() ?? {}, ledger.updateTime);
  } catch (error) {
    reportError(error, { action: "split_stamp", level: "warning" });
  }

  const monthsRef = ledgerRef.collection("months");
  const fromSince = (
    await (from ? monthsRef.where(FieldPath.documentId(), ">=", from.slice(0, 7)) : monthsRef).get()
  ).docs.map((d) => d.id);
  // Payments count whatever their date, so months before "split from" that hold one
  // need their balances too: on first setup they have none yet (PR #418 review).
  const withPayments = (
    await ledgerRef.collection("entries").where("kind", "==", PAYMENT).select("month").get()
  ).docs
    .map((d) => d.get("month"))
    .filter((m): m is string => typeof m === "string" && MONTH_RE.test(m));
  const months = [...new Set([...fromSince, ...withPayments])].sort();
  // A few months at a time: one by one, a log with years of history kept its members'
  // summaries and balances stale for the whole run (PR #418 review).
  for (let i = 0; i < months.length; i += RECOMPUTE_BATCH) {
    await Promise.all(
      months.slice(i, i + RECOMPUTE_BATCH).map((month) => recomputeMonth(db, ledgerRef, month)),
    );
  }
  await syncBalances(db, ledgerRef, "all");
};

/**
 * When a log's split settings change, the other members hear about it (split_changed).
 * Turning split costs on or off, or moving "split from", also changes which expenses
 * count: stamp the ones that now count, then rebuild every month from the earlier of the
 * old and new start, then the balances. Changing proportions alone does nothing more:
 * they apply to entries logged from then on.
 */
export const onLedgerSplitChanged = onDocumentUpdated(
  // A long-lived log turned on with an early "split from" stamps and rebuilds years of
  // entries; give it the time and memory that takes.
  // One event per instance, so a long backfill never shares an instance with other
  // logs' changes; set here rather than left to the defaults, which allow sharing once a
  // function has a whole CPU.
  {
    document: "ledgers/{ledgerId}",
    timeoutSeconds: 300,
    memory: "512MiB",
    concurrency: 1,
  },
  withSentry("onLedgerSplitChanged", async (event) => {
    const before = event.data?.before?.data();
    const after = event.data?.after?.data();
    if (!before || !after || after.deleting === true) return;
    const was = (before.split ?? null) as SplitSettings | null;
    const now = (after.split ?? null) as SplitSettings | null;
    const change = splitChangeKind(was, now);
    const db = getFirestore();
    if (change) {
      try {
        await notifySplitChanged(db, event.params.ledgerId, after, change);
      } catch (error) {
        reportError(error, { action: "split_changed_notice", level: "warning" });
      }
    }
    if (!splitScopeChanged(was, now)) return;

    const ledgerRef = db.collection("ledgers").doc(event.params.ledgerId);
    const lockRef = ledgerRef.collection("balances").doc("backfill");

    // One backfill at a time per log: a change that arrives while one runs is left for
    // it, and it goes again once from the earliest day they reach back to. So flipping
    // the switch back and forth costs two runs, not one each (PR #418 review).
    const claim = await db.runTransaction(async (tx) => {
      const result = claimBackfill(
        (await tx.get(lockRef)).data(),
        earlierDay(was?.since, now?.since),
        Date.now(),
      );
      tx.set(lockRef, result.lock);
      return result;
    });
    if (!claim.run) return;

    let from = claim.from;
    for (;;) {
      await backfill(db, ledgerRef, from);
      const done = await db.runTransaction(async (tx) => {
        const result = finishBackfill((await tx.get(lockRef)).data(), Date.now());
        tx.set(lockRef, result.lock);
        return result;
      });
      if (!done.again) break;
      from = done.from;
    }
  }),
);
