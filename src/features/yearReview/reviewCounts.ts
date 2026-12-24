import { storage } from "@/platform";

/**
 * What the dashboard knows about whether a person logged enough of a year for its review
 * (useReviewEligible), so the count queries behind it run rarely. A yes is kept on the
 * user doc (users.yearReview.{year}.eligibleAt); a no is kept here.
 */

/**
 * The most logs one check counts in: a count query each, so the cost stays bounded for
 * someone in many logs. The ones most likely to hold their entries go first
 * (countedLogs), and the count stops as soon as there's enough.
 */
export const MAX_COUNTED_LOGS = 10;

/** `ledgerIds` to count, the personal log first, at most MAX_COUNTED_LOGS. */
export const countedLogs = (
  ledgerIds: ReadonlyArray<string>,
  personalLedgerId?: string | null,
): string[] =>
  [...ledgerIds]
    .sort((a, b) => Number(b === personalLedgerId) - Number(a === personalLedgerId))
    .slice(0, MAX_COUNTED_LOGS);

/**
 * A count that came out short, kept on the device for the rest of that local day, so a
 * short year isn't counted on every load. Logging an entry here forgets it
 * (forgetShortCount), so the 7th entry shows the dashboard row on the next visit.
 */
export const shortCountKey = (userDocId: string, year: number) =>
  `ML__year_review_short_${userDocId}_${year}`;

/** Counts already asked for this session, by `${userDocId}|${year}|…` (shared by callers). */
export const sessionCounts = new Map<string, Promise<boolean>>();

/**
 * After the person logs an entry dated in `year`: a short count may be out of date, so
 * drop it from the device and the session. Entries logged on another device are only
 * seen there, or here the next day.
 */
export const forgetShortCount = (userDocId: string, date: string) => {
  const year = Number(date.slice(0, 4));
  if (!Number.isInteger(year)) return;
  storage.remove(shortCountKey(userDocId, year));
  const prefix = `${userDocId}|${year}|`;
  for (const key of [...sessionCounts.keys()]) {
    if (key.startsWith(prefix)) sessionCounts.delete(key);
  }
};
