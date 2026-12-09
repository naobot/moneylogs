import { untrackedLogIds } from "./trackedLogs";
import { onSchedule } from "firebase-functions/v2/scheduler";
import {
  FieldPath,
  FieldValue,
  Firestore,
  getFirestore,
  QueryDocumentSnapshot,
} from "firebase-admin/firestore";
import { reportError, withSentry } from "./sentry";
import { noticeId, noticeRunYear, PROMPT_MIN_ENTRIES } from "./yearReviewPlan";
import {
  batches,
  NOTICE_FIELD,
  NOTICE_USER_FIELDS,
  NoticeOutcome,
  needsNotice,
} from "./yearReviewNoticePlan";

/** Users looked at side by side. */
const BATCH_SIZE = 10;
/** No new batch after this much of the run (its timeout is 540 s): the rest wait an hour. */
const RUN_BUDGET_MS = 420_000;

/**
 * Whether `uid` wrote at least PROMPT_MIN_ENTRIES entries of their own in `year`, across
 * the financial logs they're in and track. Count queries (one read per thousand entries), stopping
 * at the first logs that add up to enough.
 */
export const hasEnoughEntries = async (
  db: Firestore,
  uid: string,
  year: number,
  /** Logs the person untracked (trackedLogs.ts): left out of the count. */
  untracked: ReadonlySet<string> = new Set(),
) => {
  const ledgers = await db.collection("ledgers").where("memberUids", "array-contains", uid).get();
  let total = 0;
  for (const ledger of ledgers.docs) {
    if (ledger.get("deleting") || untracked.has(ledger.id)) continue;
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

/** One person: count, notify if enough, and mark the outcome on their user doc. */
const noticeOne = async (
  db: Firestore,
  user: QueryDocumentSnapshot,
  year: number,
): Promise<NoticeOutcome> => {
  const ref = user.ref.collection("notifications").doc(noticeId(year));
  // Sent by a run that stopped before marking it.
  let outcome: NoticeOutcome = (await ref.get()).exists ? "sent" : "below";
  if (
    outcome === "below" &&
    (await hasEnoughEntries(db, user.get("userId") as string, year, untrackedLogIds(user.data())))
  ) {
    try {
      await ref.create({
        type: "year_review_ready",
        year,
        createdAt: FieldValue.serverTimestamp(),
        readAt: null,
      });
    } catch (err) {
      // ALREADY_EXISTS: an overlapping run got there first.
      if ((err as { code?: number }).code !== 6) throw err;
    }
    outcome = "sent";
  }
  await user.ref.update(new FieldPath(NOTICE_FIELD, String(year)), outcome);
  return outcome;
};

/**
 * Hourly, 23–27 Dec (UTC): "your 2026 in review is ready" in each person's inbox, from
 * 10:00 on 24 Dec in their zone, for anyone with PROMPT_MIN_ENTRIES of their own entries
 * in the year. sendPushOnNotification pushes it like any other (year_review_ready can be
 * switched off). The id is fixed per year and written with create(), so overlapping or
 * repeated runs can't send two.
 *
 * Each run reads the user docs (zone, uid and the year's mark) and looks only at people
 * who are due and not yet marked, ten at a time, stopping well before the timeout. Once
 * someone is marked (sent, or below the minimum) later runs skip them without a read, so
 * a run that runs out of time leaves the rest for the next hour, not the same people.
 */
export const notifyYearReview = onSchedule(
  { schedule: "every 60 minutes", timeoutSeconds: 540 },
  withSentry("notifyYearReview", async () => {
    const started = Date.now();
    const year = noticeRunYear(started);
    if (year == null) return;
    const db = getFirestore();
    const users = await db
      .collection("users")
      .select(...NOTICE_USER_FIELDS)
      .get();
    const pending = users.docs.filter((u) =>
      needsNotice({
        year,
        now: started,
        timezone: u.get("timezone"),
        uid: u.get("userId"),
        marked: u.get(new FieldPath(NOTICE_FIELD, String(year))),
      }),
    );

    const counts = { sent: 0, below: 0, failed: 0, left: 0 };
    const groups = batches(pending, BATCH_SIZE);
    for (const [i, group] of groups.entries()) {
      if (Date.now() - started > RUN_BUDGET_MS) {
        counts.left = groups.slice(i).reduce((n, g) => n + g.length, 0);
        break;
      }
      await Promise.all(
        group.map(async (user) => {
          try {
            counts[await noticeOne(db, user, year)] += 1;
          } catch (err) {
            counts.failed += 1;
            reportError(err, { action: "notify_year_review", extra: { userDocId: user.id } });
          }
        }),
      );
    }
    console.log(
      `notifyYearReview ${year}: ${users.size} users, ${pending.length} due; ` +
        `${counts.sent} sent, ${counts.below} below the minimum, ${counts.failed} failed, ` +
        `${counts.left} left for the next run`,
    );
  }),
);
