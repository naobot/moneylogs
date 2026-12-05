import { storage } from "@/platform";
import { todayInTz } from "@/utils/ledger";

/**
 * Dev only: `?review-date=2026-12-24` makes the year in review act as if today were that
 * day (`?review-date=` clears it), so the pop-up and the slides can be tried any time of
 * year. Kept on the device so it survives moving between pages. The emulator's
 * getYearReview honours the same date; production ignores both.
 */
export const REVIEW_DATE_KEY = "ML__review_date";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Called once at start-up (dev builds): picks the date up from the address. */
export const captureReviewDate = (url: URL): boolean => {
  if (!url.searchParams.has("review-date")) return false;
  const day = url.searchParams.get("review-date") ?? "";
  if (DAY.test(day)) storage.set(REVIEW_DATE_KEY, day);
  else storage.remove(REVIEW_DATE_KEY);
  url.searchParams.delete("review-date");
  return true;
};

/** The dev stand-in for today, if one is set (always undefined in production). */
export const reviewDateOverride = (): string | undefined => {
  if (!import.meta.env.DEV) return undefined;
  const day = storage.get(REVIEW_DATE_KEY);
  return day && DAY.test(day) ? day : undefined;
};

/** Today for the year in review, in the person's zone (or the dev stand-in). */
export const reviewToday = (timezone?: string | null): string =>
  reviewDateOverride() ?? todayInTz(timezone);
