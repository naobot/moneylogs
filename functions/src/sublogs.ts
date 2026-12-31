import { onCall, HttpsError } from "firebase-functions/v2/https";
import { onDocumentUpdated, onDocumentWritten } from "firebase-functions/v2/firestore";
import {
  DocumentReference,
  FieldPath,
  FieldValue,
  Firestore,
  getFirestore,
  Timestamp,
} from "firebase-admin/firestore";
import { fixedCategoryIds } from "./ledgerBudget";
import { alertBudgetsIfCurrent, recomputeMonth } from "./ledgerMonths";
import {
  addLinkedCategory,
  countedUids,
  latestCurrentMonth,
  LINK_ERROR_MESSAGES,
  LinkableCategory,
  LinkableLedger,
  linkedCategoryName,
  markCategoryUnlinked,
  newlyCountedUids,
  ParentLink,
  parseLinkRequest,
  parseUnlinkRequest,
  planLinkCleanup,
  rollupDocId,
  rollupFor,
  sublogFixedChanged,
  RollupDoc,
  SublogLink,
  sublogCountedNotificationId,
  validateLink,
} from "./ledgerRollup";
import { MonthAggregate } from "./ledgerAggregate";
import { freshMonth } from "./ledgerRepair";
import { splitLogOf } from "./splitPlan";
import { reportError, withSentry, withSentryCall } from "./sentry";
import { callerUserDoc, inbox } from "./friends";

/**
 * Sublogs: a ledger whose spending also counts as one category of another ledger.
 * Pure rules live in ledgerRollup.ts; this file does the Firestore work.
 *
 * - sublogLinks/{linkId}: the one record naming both ledgers (child, parent, line, first
 *   month). Server-only. Everything here goes through it, never through what clients can
 *   edit (categories) or read across the link.
 * - ledgers/{child}.parentLink and the parent's category marker carry only the link id:
 *   a ledger id is enough to join a ledger with room, so neither side learns the other's.
 * - ledgers/{parent}/rollups/{YYYY-MM}__{linkId} holds that month of the child, counting
 *   only entries by parent members. Rebuilt from the child's entries, so it's idempotent.
 * - ledgers/{parent}.hasRollups (server-only) makes its months/ docs merge them in
 *   (ledgerMonths.recomputeMonth), even after the line is renamed, archived or removed.
 * - Ending a link (unlinking, or deleting the child) freezes the roll-ups up to now from
 *   the child's entries at that moment, so past months keep their totals, and drops later
 *   (future-dated) ones.
 */

const ledgers = (db: Firestore) => db.collection("ledgers");
const links = (db: Firestore) => db.collection("sublogLinks");

const asLedger = (
  id: string,
  data: FirebaseFirestore.DocumentData | undefined,
): LinkableLedger => ({
  id,
  ...(data as Omit<LinkableLedger, "id">),
});

const memberOf = (snap: FirebaseFirestore.DocumentSnapshot, uid: string) =>
  ((snap.get("memberUids") as string[] | undefined) ?? []).includes(uid);

type CategoryList = Parameters<typeof fixedCategoryIds>[0];

/** A sublog's own fixed categories: what of it the parent counts as fixed (rollupFor). */
const childFixedIds = (child: FirebaseFirestore.DocumentSnapshot): ReadonlySet<string> =>
  fixedCategoryIds((child.get("categories") as CategoryList | undefined) ?? []);

/**
 * Rebuild one month's roll-up for a sublog, through its link as it is right now: the
 * child's parentLink and the link record are read in the same transaction as the
 * entries, so a caller holding an older picture of the link (an import that started
 * before a re-link) can't update a link that has since been replaced. Returns the parent
 * to refresh, or null when nothing rolls up (no live link, a month before it, either
 * ledger gone, or the month frozen). An emptied month still returns the parent, so its
 * summary drops what the roll-up held.
 */
const syncRollup = (
  db: Firestore,
  childId: string,
  month: string,
): Promise<DocumentReference | null> =>
  db.runTransaction(async (tx) => {
    const childRef = ledgers(db).doc(childId);
    const child = await tx.get(childRef);
    const linkId = (child.get("parentLink") as ParentLink | undefined)?.linkId;
    if (!child.exists || !linkId) return null;
    const data = (await tx.get(links(db).doc(linkId))).data() as SublogLink | undefined;
    if (!data || data.endedAt || data.childId !== childId || month < data.since) return null;
    const parentRef = ledgers(db).doc(data.parentId);
    const parent = await tx.get(parentRef);
    if (!parent.exists || parent.get("deleting") === true) return null;
    const rollupRef = parentRef.collection("rollups").doc(rollupDocId(month, linkId));
    const existing = await tx.get(rollupRef);
    if (existing.get("frozen") === true) return null;
    const entries = await tx.get(childRef.collection("entries").where("month", "==", month));
    const rollup = rollupFor(
      entries.docs.map((d) => d.data()),
      (parent.get("memberUids") as string[] | undefined) ?? [],
      data.categoryId,
      childFixedIds(child),
      splitLogOf(child.data()),
    );
    if (rollup.entryCount === 0) {
      if (existing.exists) tx.delete(rollupRef);
    } else {
      tx.set(rollupRef, {
        month,
        linkId,
        categoryId: data.categoryId,
        ...rollup,
        computedAt: FieldValue.serverTimestamp(),
      });
    }
    return parentRef;
  });

/**
 * How a rebuild treats budget alerts. "send": any now due go out, as after spending.
 * "skip": none, for a rebuild that only re-reads what was already spent (a sublog's fixed
 * categories changed, a backfill): changing which categories are fixed sends no alert in
 * any log, so it mustn't through a sublog either. Due ones go out with the next entry.
 */
export type RebuildAlerts = "send" | "skip";

/** Recompute a parent's month with its roll-ups, then any budget alerts now due. */
const refreshParentMonth = async (
  db: Firestore,
  parentRef: DocumentReference,
  month: string,
  alerts: RebuildAlerts = "send",
): Promise<void> => {
  const aggregate = await recomputeMonth(db, parentRef, month);
  if (alerts === "skip") return;
  const parent = await parentRef.get();
  await alertBudgetsIfCurrent({
    db,
    ledgerRef: parentRef,
    ledger: parent.data() ?? {},
    month,
    aggregate,
  });
};

/**
 * Carry one month of a sublog into its parent, through whatever link the sublog has now.
 * Best-effort: a failure is reported, never thrown, so it can't hold up the sublog's own
 * summary. The next write to that month, or a member change, rebuilds it.
 */
export const rollUpMonth = async (
  db: Firestore,
  childId: string,
  month: string,
  alerts: RebuildAlerts = "send",
): Promise<void> => {
  try {
    const parentRef = await syncRollup(db, childId, month);
    if (parentRef) await refreshParentMonth(db, parentRef, month, alerts);
  } catch (error) {
    reportError(error, { action: "sublog_rollup", extra: { month } });
  }
};

/**
 * A log's months worked out from its entries and its sublogs' entries as they are now,
 * without writing anything: for a reader that needs them exact rather than as the
 * triggers last left them (closing a goal: functions/src/goals.ts), and that shouldn't
 * compete with the log's own writes. The same sums recomputeLedgerMonth stores
 * (freshMonth, rollupFor), with the roll-ups chosen the way the triggers settle them:
 * - a live link's months from `since` on: built from the sublog's entries now (a frozen
 *   one kept, as syncRollup keeps it);
 * - an ended link's frozen months: kept, unless a live link between the same two logs
 *   has taken the month over (handOverFrozenMonths removes those), so a relink part-way
 *   through its handover counts the sublog once.
 * Months with nothing in them are absent.
 */
export const readMonthsFromEntries = async (
  db: Firestore,
  ledgerRef: DocumentReference,
  months: ReadonlyArray<string>,
): Promise<Map<string, MonthAggregate>> => {
  const first = months[0];
  const last = months[months.length - 1];
  const inRange = <Q extends FirebaseFirestore.Query>(q: Q) =>
    q.where("month", ">=", first).where("month", "<=", last);
  const [ledger, entries] = await Promise.all([
    ledgerRef.get(),
    inRange(ledgerRef.collection("entries")).get(),
  ]);
  const rollupsByMonth = new Map<string, Partial<RollupDoc>[]>();
  const add = (month: string, rollup: Partial<RollupDoc>) =>
    rollupsByMonth.set(month, [...(rollupsByMonth.get(month) ?? []), rollup]);

  if (ledger.get("hasRollups") === true) {
    const [all, stored] = await Promise.all([
      links(db).where("parentId", "==", ledgerRef.id).get(),
      inRange(ledgerRef.collection("rollups")).get(),
    ]);
    const byId = new Map(all.docs.map((d) => [d.id, d.data() as SublogLink]));
    const live = [...byId.entries()].filter(([, link]) => !link.endedAt);
    const liveFor = new Map(live.map(([id, link]) => [link.childId, { id, link }]));
    const frozenLive = new Set<string>();
    for (const doc of stored.docs) {
      const month = doc.get("month") as string;
      const linkId = doc.get("linkId") as string;
      const link = byId.get(linkId);
      if (!link) continue;
      if (!link.endedAt) {
        if (doc.get("frozen") === true) {
          frozenLive.add(`${linkId}__${month}`);
          add(month, doc.data() as Partial<RollupDoc>);
        }
        continue;
      }
      const taker = liveFor.get(link.childId);
      if (taker && taker.link.since <= month) continue;
      add(month, doc.data() as Partial<RollupDoc>);
    }
    const parentMembers = (ledger.get("memberUids") as string[] | undefined) ?? [];
    for (const [linkId, link] of live) {
      const childRef = ledgers(db).doc(link.childId);
      const [child, childEntries] = await Promise.all([
        childRef.get(),
        inRange(childRef.collection("entries")).get(),
      ]);
      const parentLinkId = (child.get("parentLink") as ParentLink | undefined)?.linkId;
      if (!child.exists || parentLinkId !== linkId) continue;
      const byMonth = new Map<string, FirebaseFirestore.DocumentData[]>();
      for (const d of childEntries.docs) {
        const month = d.get("month") as string;
        byMonth.set(month, [...(byMonth.get(month) ?? []), d.data()]);
      }
      for (const [month, list] of byMonth) {
        if (month < link.since || frozenLive.has(`${linkId}__${month}`)) continue;
        const rollup = rollupFor(
          list,
          parentMembers,
          link.categoryId,
          childFixedIds(child),
          splitLogOf(child.data()),
        );
        if (rollup.entryCount > 0)
          add(month, { month, linkId, categoryId: link.categoryId, ...rollup });
      }
    }
  }

  const entriesByMonth = new Map<string, FirebaseFirestore.DocumentData[]>();
  for (const d of entries.docs) {
    const month = d.get("month") as string;
    entriesByMonth.set(month, [...(entriesByMonth.get(month) ?? []), d.data()]);
  }
  const out = new Map<string, MonthAggregate>();
  for (const month of months) {
    const own = entriesByMonth.get(month) ?? [];
    const rollups = rollupsByMonth.get(month) ?? [];
    if (!own.length && !rollups.length) continue;
    out.set(month, freshMonth(own, rollups, splitLogOf(ledger.data())));
  }
  return out;
};

/**
 * Rebuild every month a link covers: the child's months from `since` on, any of its live
 * roll-ups already in the parent (a month the child has since emptied), and `alsoMonths`
 * (months a handover just took from an earlier link, which may now be empty).
 */
export const rebuildLink = async (
  db: Firestore,
  linkId: string,
  alsoMonths: ReadonlyArray<string> = [],
  alerts: RebuildAlerts = "send",
): Promise<void> => {
  const data = (await links(db).doc(linkId).get()).data() as SublogLink | undefined;
  if (!data || data.endedAt) return;
  const [childMonths, existing] = await Promise.all([
    ledgers(db)
      .doc(data.childId)
      .collection("months")
      .where(FieldPath.documentId(), ">=", data.since)
      .select()
      .get(),
    ledgers(db).doc(data.parentId).collection("rollups").where("linkId", "==", linkId).get(),
  ]);
  const months = new Set([...childMonths.docs.map((d) => d.id), ...alsoMonths]);
  for (const doc of existing.docs) {
    const month = doc.get("month") as string;
    if (month >= data.since && doc.get("frozen") !== true) months.add(month);
  }
  for (const month of [...months].sort()) await rollUpMonth(db, data.childId, month, alerts);
};

/**
 * A new link between two logs that were linked before takes over the months it covers:
 * the ended links' frozen roll-ups from `since` on are removed, so nothing counts twice.
 * Months before `since` stay with the earlier line. Only ended links are touched, and
 * only while `link` is still the sublog's live link (checked in the same transaction), so
 * a slow request can't remove a newer link's roll-ups. Returns the months it removed,
 * which the caller must rebuild: one the sublog has since emptied would otherwise keep
 * the old amount in the parent's summary.
 */
const handOverFrozenMonths = async (db: Firestore, link: SublogLink): Promise<string[]> => {
  const earlier = await links(db)
    .where("childId", "==", link.childId)
    .where("parentId", "==", link.parentId)
    .get();
  const rollups = ledgers(db).doc(link.parentId).collection("rollups");
  const childRef = ledgers(db).doc(link.childId);
  const taken = new Set<string>();
  for (const old of earlier.docs) {
    if (old.id === link.linkId || !old.get("endedAt")) continue;
    const months = await db.runTransaction(async (tx) => {
      const child = await tx.get(childRef);
      if ((child.get("parentLink") as ParentLink | undefined)?.linkId !== link.linkId) return [];
      const docs = await tx.get(rollups.where("linkId", "==", old.id));
      const mine = docs.docs.filter((d) => (d.get("month") as string) >= link.since);
      for (const doc of mine) tx.delete(doc.ref);
      return mine.map((d) => d.get("month") as string);
    });
    for (const month of months) taken.add(month);
  }
  return [...taken];
};

/**
 * End a link, all in one transaction: freeze its roll-ups up to now from the child's
 * entries as they are at that moment (including edits whose own roll-up hadn't run, and
 * months that had none yet), drop later (future-dated) ones, clear the child's parentLink
 * and mark the parent's line as unlinked. Earlier links between the same logs lose their
 * frozen months from `since` on, as on linking. Nothing done to the sublog afterwards can
 * change what the parent keeps. With `callerUid`, the caller must be a member of one of
 * the two logs, checked in the same transaction. The months it touched are recorded on
 * the link, and finishEndedSublogLinks recomputes those parent months, retrying until
 * it's through. Returns false if the link had already ended (or never existed).
 */
export const detachSublog = async (
  db: Firestore,
  linkId: string,
  { callerUid }: { callerUid?: string } = {},
): Promise<boolean> => {
  const linkRef = links(db).doc(linkId);
  return db.runTransaction(async (tx) => {
    const link = await tx.get(linkRef);
    const data = link.data() as SublogLink | undefined;
    if (!data || data.endedAt) return false;
    const childRef = ledgers(db).doc(data.childId);
    const parentRef = ledgers(db).doc(data.parentId);
    const [child, parent] = await Promise.all([tx.get(childRef), tx.get(parentRef)]);
    if (callerUid !== undefined && !memberOf(child, callerUid) && !memberOf(parent, callerUid)) {
      throw new HttpsError("permission-denied", "Only members of these logs can unlink them.");
    }
    const horizon = latestCurrentMonth(Date.now());
    const [rollups, entries] = parent.exists
      ? await Promise.all([
          tx.get(parentRef.collection("rollups").where("linkId", "==", linkId)),
          child.exists
            ? tx.get(
                childRef
                  .collection("entries")
                  .where("month", ">=", data.since)
                  .where("month", "<=", horizon),
              )
            : null,
        ])
      : [null, null];
    // Earlier links between the same logs keep nothing from `since` on: this link's frozen
    // months replace theirs. Done here too, not only on linking (handOverFrozenMonths), so
    // a handover that never ran can't leave both counted.
    const earlier = parent.exists
      ? (
          await tx.get(
            links(db).where("childId", "==", data.childId).where("parentId", "==", data.parentId),
          )
        ).docs
          .filter((d) => d.id !== linkId && d.get("endedAt"))
          .map((d) => d.id)
      : [];
    const handedOver: FirebaseFirestore.QueryDocumentSnapshot[] = [];
    for (let i = 0; i < earlier.length; i += 30) {
      const found = await tx.get(
        parentRef.collection("rollups").where("linkId", "in", earlier.slice(i, i + 30)),
      );
      handedOver.push(...found.docs.filter((d) => (d.get("month") as string) >= data.since));
    }
    const plan = planLinkCleanup({
      rollupMonths: (rollups?.docs ?? []).map((d) => d.get("month") as string),
      entryMonths: (entries?.docs ?? []).map((d) => d.get("month") as string),
      since: data.since,
      horizon,
    });
    const rollupRef = (month: string) =>
      parentRef.collection("rollups").doc(rollupDocId(month, linkId));
    const existing = new Set((rollups?.docs ?? []).map((d) => d.get("month") as string));
    const memberUids = (parent.get("memberUids") as string[] | undefined) ?? [];
    for (const month of plan.keep) {
      if (!entries) {
        // The sublog is gone: keep what was rolled up.
        if (existing.has(month)) tx.update(rollupRef(month), { frozen: true });
        continue;
      }
      const rollup = rollupFor(
        entries.docs.filter((d) => d.get("month") === month).map((d) => d.data()),
        memberUids,
        data.categoryId,
        childFixedIds(child),
        splitLogOf(child.data()),
      );
      if (rollup.entryCount > 0) {
        tx.set(rollupRef(month), {
          month,
          linkId,
          categoryId: data.categoryId,
          ...rollup,
          frozen: true,
          computedAt: FieldValue.serverTimestamp(),
        });
      } else if (existing.has(month)) {
        tx.delete(rollupRef(month));
      }
    }
    for (const month of plan.drop) tx.delete(rollupRef(month));
    for (const doc of handedOver) tx.delete(doc.ref);
    tx.update(linkRef, {
      endedAt: FieldValue.serverTimestamp(),
      endHorizon: horizon,
      cleanupPending: true,
      cleanupMonths: [
        ...new Set([
          ...plan.keep,
          ...plan.drop,
          ...handedOver.map((d) => d.get("month") as string),
        ]),
      ].sort(),
    });
    if (child.exists && (child.get("parentLink") as ParentLink | undefined)?.linkId === linkId) {
      tx.update(childRef, { parentLink: FieldValue.delete() });
    }
    if (parent.exists) {
      const categories = (parent.get("categories") as LinkableCategory[] | undefined) ?? [];
      tx.update(parentRef, {
        categories: markCategoryUnlinked(categories, linkId, Timestamp.now()),
      });
    }
    return true;
  });
};

/**
 * Finish ending a link: recompute the parent months its roll-ups were frozen or dropped
 * in (detachSublog), then clear `cleanupPending`. Idempotent, so a retry after a failure
 * redoes it.
 */
const finishEndedLink = async (db: Firestore, linkId: string): Promise<void> => {
  const linkRef = links(db).doc(linkId);
  const data = (await linkRef.get()).data() as
    | (SublogLink & { cleanupPending?: boolean; cleanupMonths?: string[] })
    | undefined;
  if (!data?.cleanupPending) return;
  const parentRef = ledgers(db).doc(data.parentId);
  if ((await parentRef.get()).exists) {
    for (const month of data.cleanupMonths ?? []) await refreshParentMonth(db, parentRef, month);
  }
  await linkRef.update({ cleanupPending: FieldValue.delete() });
};

/**
 * Runs the clean-up of every link that has ended (finishEndedLink). Retried on failure,
 * so a link can't stay half-ended with future-dated spending still in its parent.
 */
export const finishEndedSublogLinks = onDocumentWritten(
  { document: "sublogLinks/{linkId}", retry: true },
  withSentry("finishEndedSublogLinks", async (event) => {
    if (event.data?.after?.get("cleanupPending") !== true) return;
    await finishEndedLink(getFirestore(), event.params.linkId);
  }),
);

/**
 * Tell people that their spending in a sublog now counts in its parent, where members
 * who aren't in the sublog can see it: everyone in both logs on a link (bar whoever
 * linked), and whoever a join starts counting. A notice from an earlier link between the
 * same two logs is replaced, not stacked. Best-effort: reported, never thrown, so a
 * failed notice can't undo a link.
 */
const notifyCounted = async (
  db: Firestore,
  {
    linkId,
    uids,
    reason,
    actorName,
  }: {
    linkId: string;
    uids: ReadonlyArray<string>;
    reason: "linked" | "joined";
    actorName?: string;
  },
): Promise<void> => {
  if (uids.length === 0) return;
  try {
    const data = (await links(db).doc(linkId).get()).data() as SublogLink | undefined;
    if (!data || data.endedAt) return;
    const [child, parent] = await Promise.all([
      ledgers(db).doc(data.childId).get(),
      ledgers(db).doc(data.parentId).get(),
    ]);
    const lineName =
      ((parent.get("categories") as LinkableCategory[] | undefined) ?? []).find(
        (c) => c.id === data.categoryId,
      )?.name ?? "";
    // Looked up by uid in users/, never through the sublog's member refs: those can point
    // at any document, which would send the notice (and the parent's id) to its inbox.
    const users: FirebaseFirestore.QueryDocumentSnapshot[] = [];
    const unique = [...new Set(uids)];
    for (let i = 0; i < unique.length; i += 30) {
      const found = await db
        .collection("users")
        .where("userId", "in", unique.slice(i, i + 30))
        .get();
      users.push(...found.docs);
    }
    const id = sublogCountedNotificationId(linkId);
    for (const user of users) {
      const box = inbox(db, user.id);
      const batch = db.batch();
      const earlier = await box.where("groupId", "==", data.childId).get();
      for (const doc of earlier.docs) {
        if (
          doc.id !== id &&
          doc.get("type") === "sublog_counted" &&
          doc.get("parentId") === data.parentId
        ) {
          batch.delete(doc.ref);
        }
      }
      batch.set(box.doc(id), {
        type: "sublog_counted",
        logKind: "ledger",
        groupId: data.childId,
        groupName: (child.get("title") as string | undefined) ?? "",
        // Only ever sent to people in both logs, who can open either.
        parentId: data.parentId,
        parentTitle: (parent.get("title") as string | undefined) ?? "",
        lineName,
        reason,
        ...(actorName ? { actorName } : {}),
        createdAt: FieldValue.serverTimestamp(),
        readAt: null,
      });
      await batch.commit();
    }
  } catch (error) {
    reportError(error, { action: "sublog_counted_notice", level: "warning" });
  }
};

/**
 * A ledger being deleted, already flagged `deleting`: no link can be made to or from it
 * now (validateLink), so the links read here are all it will ever have. As a sublog, its
 * link ends and the parent keeps its past months, frozen before its entries go. As a
 * parent, its sublogs stand alone again (its roll-ups go with it).
 */
export const endSublogLinks = async (db: Firestore, ledgerId: string): Promise<void> => {
  const ledger = await ledgers(db).doc(ledgerId).get();
  const linkId = (ledger.get("parentLink") as ParentLink | undefined)?.linkId;
  if (linkId) await detachSublog(db, linkId);
  await releaseSublogs(db, ledgerId);
};

/** A parent being deleted: its sublogs stand alone again (its roll-ups go with it). */
const releaseSublogs = async (db: Firestore, parentId: string): Promise<void> => {
  const live = await links(db).where("parentId", "==", parentId).get();
  for (const link of live.docs) {
    const data = link.data() as SublogLink;
    if (data.endedAt) continue;
    await db.runTransaction(async (tx) => {
      const childRef = ledgers(db).doc(data.childId);
      const child = await tx.get(childRef);
      tx.update(link.ref, { endedAt: FieldValue.serverTimestamp() });
      if (child.exists && (child.get("parentLink") as ParentLink | undefined)?.linkId === link.id) {
        tx.update(childRef, { parentLink: FieldValue.delete() });
      }
    });
  }
};

/**
 * Make one of your logs count as a category of another: { childId, parentId, since,
 * name? }. `since` ("YYYY-MM") is the first month that counts; the app sends the current
 * month, or "1970-01" when the person includes the log's history. The caller is in both
 * logs, so may name both.
 */
export const linkSublog = onCall(
  withSentryCall("linkSublog", async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Sign in first.");
    const req = parseLinkRequest(request.data);
    if (!req) {
      throw new HttpsError("invalid-argument", "Expected { childId, parentId, since, name? }.");
    }
    const db = getFirestore();
    const childRef = ledgers(db).doc(req.childId);
    const parentRef = ledgers(db).doc(req.parentId);
    const linkRef = links(db).doc();
    const linkId = linkRef.id;

    const { record, counted } = await db.runTransaction(async (tx) => {
      const [child, parent] = await Promise.all([tx.get(childRef), tx.get(parentRef)]);
      if (!child.exists || !parent.exists) throw new HttpsError("not-found", "No such log.");
      const childLedger = asLedger(child.id, child.data());
      const parentLedger = asLedger(parent.id, parent.data());
      const error = validateLink({ parent: parentLedger, child: childLedger, callerUid: uid });
      if (error) {
        throw new HttpsError(
          error === "not-member" ? "permission-denied" : "failed-precondition",
          LINK_ERROR_MESSAGES[error],
        );
      }
      const added = addLinkedCategory(parentLedger.categories ?? [], {
        linkId,
        name: linkedCategoryName(req.name, childLedger.title),
        linkedAt: Timestamp.now(),
      });
      const parentLink: ParentLink = {
        linkId,
        categoryId: added.categoryId,
        since: req.since,
        linkedBy: uid,
      };
      const link: SublogLink = { ...parentLink, childId: child.id, parentId: parent.id };
      tx.set(linkRef, { ...link, linkedAt: FieldValue.serverTimestamp() });
      tx.update(parentRef, { categories: added.categories, hasRollups: true });
      tx.update(childRef, {
        parentLink: { ...parentLink, linkedAt: FieldValue.serverTimestamp() },
      });
      return {
        record: link,
        counted: countedUids(childLedger.memberUids, parentLedger.memberUids),
      };
    });

    const handedOver = await handOverFrozenMonths(db, record);
    await rebuildLink(db, linkId, handedOver);
    // Everyone else whose spending now shows in the parent hears about it.
    const me = await callerUserDoc(db, uid).catch(() => null);
    await notifyCounted(db, {
      linkId,
      uids: counted.filter((u) => u !== uid),
      reason: "linked",
      actorName: (me?.get("displayName") as string | undefined) ?? undefined,
    });
    return { categoryId: record.categoryId, linkId };
  }),
);

/**
 * End a sublog's link: { linkId }. Any member of either log may: the sublog's members see
 * the id on its parentLink, the parent's on its line.
 */
export const unlinkSublog = onCall(
  withSentryCall("unlinkSublog", async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Sign in first.");
    const req = parseUnlinkRequest(request.data);
    if (!req) throw new HttpsError("invalid-argument", "Expected { linkId }.");
    const unlinked = await detachSublog(getFirestore(), req.linkId, { callerUid: uid });
    return { unlinked };
  }),
);

const sameMembers = (a: unknown, b: unknown): boolean => {
  const x = new Set(Array.isArray(a) ? a : []);
  const y = new Set(Array.isArray(b) ? b : []);
  return x.size === y.size && [...x].every((v) => y.has(v));
};

/**
 * Who counts in a roll-up depends on both logs' members, so a join (or a removal) on
 * either side rebuilds the link's live months, and tells whoever it starts counting.
 * What of it counts as fixed depends on the sublog's fixed categories, so a change to
 * those rebuilds its live months too, sending no budget alerts (sublogFixedChanged).
 * Frozen months stay as they were. (The
 * name predates the second job; renaming a deployed function deletes it first.)
 */
export const rebuildSublogsOnMemberChange = onDocumentUpdated(
  "ledgers/{ledgerId}",
  withSentry("rebuildSublogsOnMemberChange", async (event) => {
    const before = event.data?.before?.data();
    const after = event.data?.after?.data();
    if (!before || !after || after.deleting === true) return;
    const db = getFirestore();
    const { ledgerId } = event.params;
    if (sameMembers(before.memberUids, after.memberUids)) {
      // A sublog's fixed categories changed: its roll-ups say what of it is fixed. Quietly:
      // no budget alerts, as marking a category fixed sends none in any log.
      if (!sublogFixedChanged(before, after)) return;
      const asChild = await links(db).where("childId", "==", ledgerId).get();
      for (const link of asChild.docs) {
        if (!(link.data() as SublogLink).endedAt) await rebuildLink(db, link.id, [], "skip");
      }
      return;
    }

    const [asChild, asParent] = await Promise.all([
      links(db).where("childId", "==", ledgerId).get(),
      links(db).where("parentId", "==", ledgerId).get(),
    ]);
    for (const link of [...asChild.docs, ...asParent.docs]) {
      const data = link.data() as SublogLink;
      if (data.endedAt) continue;
      await rebuildLink(db, link.id);
      // The other log's members, as they are now.
      const isChild = data.childId === ledgerId;
      const other = await ledgers(db)
        .doc(isChild ? data.parentId : data.childId)
        .get();
      const otherUids = other.get("memberUids") as string[] | undefined;
      const sides = isChild
        ? {
            before: { child: before.memberUids, parent: otherUids },
            after: { child: after.memberUids, parent: otherUids },
          }
        : {
            before: { child: otherUids, parent: before.memberUids },
            after: { child: otherUids, parent: after.memberUids },
          };
      await notifyCounted(db, {
        linkId: link.id,
        uids: newlyCountedUids(sides.before, sides.after),
        reason: "joined",
      });
    }
  }),
);
