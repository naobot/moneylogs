import { hourIn } from "./eveningReminderPlan";
import { dayIn } from "./knickknacks";
import { isNoticeDue } from "./yearReviewPlan";

/**
 * Where notifyYearReview records that a person has been dealt with for a year, on their
 * user doc: `yearReviewNotice.{year}` = "sent" (the notification is in their inbox) or
 * "below" (fewer than PROMPT_MIN_ENTRIES entries when checked; not counted again, and the
 * dashboard pop-up still counts for itself). The hourly scan reads it with the zone, so
 * finished users cost nothing on later runs.
 */
export const NOTICE_FIELD = "yearReviewNotice";

/**
 * The user-doc fields a run reads (a projection, to keep the read small). Everything
 * noticeOne looks at must be here: a field left out reads as missing, so leaving out
 * `logTracking` or `archivedLogs` would count logs the person doesn't track (trackedLogs.ts).
 */
export const NOTICE_USER_FIELDS = [
  "timezone",
  "userId",
  NOTICE_FIELD,
  "logTracking",
  "archivedLogs",
] as const;
export type NoticeOutcome = "sent" | "below";

/** The local hour, falling back to UTC for a missing or unknown zone (as dayIn does). */
export const localHour = (now: number, timezone: string | undefined): number => {
  try {
    return hourIn(now, timezone || "UTC");
  } catch {
    return new Date(now).getUTCHours();
  }
};

/** Whether a user doc still needs this year's notice looked at, now. */
export const needsNotice = ({
  year,
  now,
  timezone,
  uid,
  marked,
}: {
  year: number;
  now: number;
  timezone: unknown;
  uid: unknown;
  /** Their `yearReviewNotice.{year}`, if any. */
  marked: unknown;
}): boolean => {
  if (typeof uid !== "string" || marked === "sent" || marked === "below") return false;
  const zone = typeof timezone === "string" ? timezone : undefined;
  return isNoticeDue({ year, today: dayIn(now, zone), hour: localHour(now, zone) });
};

/** The users to look at in one run, at most `size` at a time. */
export const batches = <T>(items: ReadonlyArray<T>, size: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
    items.slice(i * size, (i + 1) * size),
  );
