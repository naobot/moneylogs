import { untrackedLogIds } from "./trackedLogs";
import {
  DocumentReference,
  FieldPath,
  FieldValue,
  Firestore,
  getFirestore,
} from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { awardEngagementQuietly } from "./awardEngagement";
import { callerUserRef } from "./checkIn";
import { dayIn } from "./knickknacks";
import { refreshLuckTier } from "./knickknackFind";
import { applyNoSpend, LuckState, NO_SPEND_WINDOW_DAYS, undoNoSpend } from "./luck";
import { fixedCategoryIds } from "./ledgerBudget";
import { blocksNoSpend, noSpendDayToConfirm } from "./noSpendPlan";
import { withSentryCall } from "./sentry";

/**
 * No-spend days. A day with nothing logged could be a day someone forgot, so a day only
 * counts when the person says so ("nothing spent today" on a financial log, or "nothing
 * spent on thu 26" for an earlier day of the current month). Fixed costs (rent, bills) and
 * scheduled payments don't count as spending here (isFixedSpend). Confirmed days
 * live at users/{id}/noSpendDays/{YYYY-MM-DD}, which the owner can read and only the server
 * writes. A confirmed day gives luck a small hidden lift (luck.ts applyNoSpend), smaller the
 * more days they've confirmed lately; logging an entry dated that day later takes the day
 * back, lift and all. Only today's confirmation lifts luck: luck follows how the person is
 * doing now, and ticking off a month of quiet days at once shouldn't add up to a windfall.
 */

export const ALREADY_LOGGED = "You've logged something today already.";

/**
 * The title of a financial log `uid` is in where they wrote an entry dated `day`, or null
 * if there's none (a log without a title gives ""). Logs they untracked (trackedLogs.ts)
 * don't count: the buddy isn't watching them.
 */
const loggedOn = async (
  db: Firestore,
  uid: string,
  day: string,
  untracked: ReadonlySet<string>,
): Promise<string | null> => {
  const ledgers = (
    await db.collection("ledgers").where("memberUids", "array-contains", uid).get()
  ).docs.filter((l) => l.get("deleting") !== true && !untracked.has(l.id));
  const hits = await Promise.all(
    ledgers.map((l) =>
      l.ref.collection("entries").where("authorUid", "==", uid).where("date", "==", day).get(),
    ),
  );
  // A day's own entries are few: read them all, since the first might be one that
  // doesn't count (paid by someone else, or a fixed cost in that log).
  const hit = hits.findIndex((q, i) => {
    const fixed = fixedCategoryIds(
      (ledgers[i].get("categories") as Parameters<typeof fixedCategoryIds>[0] | undefined) ?? [],
    );
    return q.docs.some((d) => blocksNoSpend(d.data(), uid, fixed));
  });
  return hit < 0 ? null : String(ledgers[hit].get("title") ?? "");
};

/** "YYYY-MM-DD", `n` days before `day`. */
const daysBefore = (day: string, n: number): string => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};

/**
 * Confirm a no-spend day: today in the caller's timezone, or `day`, an earlier day of the
 * current month. Refused if they've logged anything dated that day; confirming twice is
 * harmless.
 */
export const confirmNoSpendDayFor = async ({
  db,
  uid,
  day: requested,
  now = Date.now(),
}: {
  db: Firestore;
  uid: string;
  /** "YYYY-MM-DD"; today when absent. */
  day?: unknown;
  now?: number;
}): Promise<{ ok: true }> => {
  const userRef = await callerUserRef(db, uid);
  if (!userRef) throw new HttpsError("failed-precondition", "No user profile.");
  const user = await userRef.get();
  const today = dayIn(now, user.get("timezone") as string | undefined);
  const which = noSpendDayToConfirm(today, requested);
  if ("refused" in which) throw new HttpsError("invalid-argument", which.refused);
  const { day, isToday } = which;
  const loggedIn = await loggedOn(db, uid, day, untrackedLogIds(user.data()));
  if (loggedIn !== null) {
    // Which log, so a person confirming from a different log can see why.
    const message = isToday ? ALREADY_LOGGED : "You've logged something that day already.";
    throw new HttpsError("failed-precondition", message, { ledgerTitle: loggedIn });
  }

  const days = userRef.collection("noSpendDays");
  const dayRef = days.doc(day);
  const luckRef = userRef.collection("buddy").doc("luck");
  // Other days confirmed lately, to weigh this one by how rare it is. A plain id range:
  // voided days are deleted, so they don't count.
  const recent = days
    .where(FieldPath.documentId(), ">=", daysBefore(today, NO_SPEND_WINDOW_DAYS))
    .where(FieldPath.documentId(), "<", today);
  const { created, momentum } = await db.runTransaction(async (tx) => {
    const [daySnap, luckSnap, recentSnap] = await Promise.all([
      tx.get(dayRef),
      tx.get(luckRef),
      tx.get(recent),
    ]);
    if (daySnap.exists) return { created: false, momentum: null };
    const { next, rewarded, gain } = isToday
      ? applyNoSpend({
          state: luckSnap.data() as LuckState | undefined,
          today,
          recentDays: recentSnap.size,
        })
      : { next: null, rewarded: false, gain: 0 };
    tx.create(dayRef, { confirmedAt: FieldValue.serverTimestamp(), rewarded, gain });
    if (next) tx.set(luckRef, next);
    return { created: true, momentum: next?.momentum ?? null };
  });
  if (momentum !== null) await refreshLuckTier({ db, userRef, uid, today, now, momentum });
  if (created) await awardEngagementQuietly({ db, userId: userRef.id, type: "first_no_spend_day" });
  return { ok: true };
};

/** Today, in the caller's timezone. */
export const confirmNoSpendDay = onCall(
  withSentryCall("confirmNoSpendDay", async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Sign in first.");
    return confirmNoSpendDayFor({ db: getFirestore(), uid });
  }),
);

/**
 * An earlier day of the current month ({ day: "YYYY-MM-DD" }). Its own function rather than
 * a `day` on confirmNoSpendDay: a server from before this existed would ignore the `day` and
 * confirm today instead, where a missing function fails without writing anything.
 */
export const confirmPastNoSpendDay = onCall(
  withSentryCall("confirmPastNoSpendDay", async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Sign in first.");
    const day = (request.data as { day?: unknown } | null | undefined)?.day;
    if (typeof day !== "string") throw new HttpsError("invalid-argument", "Which day?");
    return confirmNoSpendDayFor({ db: getFirestore(), uid, day });
  }),
);

/**
 * An entry turned up dated `day`: if the author had confirmed it as a no-spend day, it no
 * longer is, and its luck lift comes back off. Quietly, with no message.
 */
export const voidNoSpendDay = async ({
  db,
  userRef,
  day,
  now = Date.now(),
}: {
  db: Firestore;
  userRef: DocumentReference;
  day: string;
  now?: number;
}): Promise<void> => {
  const dayRef = userRef.collection("noSpendDays").doc(day);
  const luckRef = userRef.collection("buddy").doc("luck");
  const momentum = await db.runTransaction(async (tx) => {
    const [daySnap, luckSnap] = await Promise.all([tx.get(dayRef), tx.get(luckRef)]);
    if (!daySnap.exists) return null;
    tx.delete(dayRef);
    const next = undoNoSpend({
      state: luckSnap.data() as LuckState | undefined,
      day,
      gain: daySnap.get("gain") as number | undefined,
    });
    if (next) tx.set(luckRef, next);
    return next?.momentum ?? null;
  });
  if (momentum === null) return;
  const user = await userRef.get();
  const uid = user.get("userId") as string | undefined;
  if (!uid) return;
  const today = dayIn(now, user.get("timezone") as string | undefined);
  await refreshLuckTier({ db, userRef, uid, today, now, momentum });
};
