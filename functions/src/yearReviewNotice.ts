import { onSchedule } from "firebase-functions/v2/scheduler";
import { FieldValue, Firestore, getFirestore } from "firebase-admin/firestore";
import { hourIn } from "./eveningReminderPlan";
import { dayIn } from "./knickknacks";
import { reportError, withSentry } from "./sentry";
import { isNoticeDue, noticeId, noticeRunYear, PROMPT_MIN_ENTRIES } from "./yearReviewPlan";

/** The local hour, falling back to UTC for a missing or unknown zone (as dayIn does). */
const localHour = (now: number, timezone: string | undefined) => {
  try {
    return hourIn(now, timezone || "UTC");
  } catch {
    return new Date(now).getUTCHours();
  }
};

/**
 * Whether `uid` wrote at least PROMPT_MIN_ENTRIES entries of their own in `year`, across
 * the financial logs they're in. Count queries (one read per thousand entries), stopping
 * at the first logs that add up to enough.
 */
export const hasEnoughEntries = async (db: Firestore, uid: string, year: number) => {
  const ledgers = await db.collection("ledgers").where("memberUids", "array-contains", uid).get();
  let total = 0;
  for (const ledger of ledgers.docs) {
    if (ledger.get("deleting")) continue;
    const counted = await ledger.ref
      .collection("entries")
      .where("authorUid", "==", uid)
      .where("date", ">=", `${year}-01-01`)
      .where("date", "<=", `${year}-12-31`)
      .count()
      .get();
    total += counted.data().count;
    if (total >= PROMPT_MIN_ENTRIES) return true;
  }
  return false;
};

/**
 * Hourly, 23–27 Dec (UTC): "your 2026 in review is ready" in each person's inbox, from
 * 10:00 on 24 Dec in their zone, for anyone with PROMPT_MIN_ENTRIES of their own entries
 * in the year. sendPushOnNotification pushes it like any other (year_review_ready can be
 * switched off). The id is fixed per year and written with create(), so overlapping or
 * repeated runs can't send two.
 *
 * Each run reads every user doc (just zone and uid) and skips anyone already notified;
 * people below the minimum are counted again next hour, which is fine at this size.
 */
export const notifyYearReview = onSchedule(
  { schedule: "every 60 minutes", timeoutSeconds: 540 },
  withSentry("notifyYearReview", async () => {
    const now = Date.now();
    const year = noticeRunYear(now);
    if (year == null) return;
    const db = getFirestore();
    const users = await db.collection("users").select("timezone", "userId").get();

    let sent = 0;
    for (const user of users.docs) {
      try {
        const timezone = user.get("timezone") as string | undefined;
        const uid = user.get("userId");
        if (typeof uid !== "string") continue;
        if (!isNoticeDue({ year, today: dayIn(now, timezone), hour: localHour(now, timezone) }))
          continue;
        const ref = user.ref.collection("notifications").doc(noticeId(year));
        if ((await ref.get()).exists) continue;
        if (!(await hasEnoughEntries(db, uid, year))) continue;
        await ref.create({
          type: "year_review_ready",
          year,
          createdAt: FieldValue.serverTimestamp(),
          readAt: null,
        });
        sent += 1;
      } catch (err) {
        // ALREADY_EXISTS: another run got there first.
        if ((err as { code?: number }).code === 6) continue;
        reportError(err, { action: "notify_year_review", extra: { userDocId: user.id } });
      }
    }
    console.log(`notifyYearReview ${year}: ${users.size} users, ${sent} notified`);
  }),
);
