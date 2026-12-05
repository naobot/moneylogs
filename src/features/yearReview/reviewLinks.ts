import type { YearReviewFrom } from "@/utils/analytics";

/** `?review=2026` on any page opens that year's review over it (YearReviewHost). */
export const REVIEW_PARAM = "review";

/** Router state a link can carry to say where the review was opened from. */
export type ReviewLinkState = { reviewFrom: YearReviewFrom };

/** `search` with the review for `year` added, keeping the page's own params. */
export const withReview = (search: string, year: number): string => {
  const params = new URLSearchParams(search);
  params.set(REVIEW_PARAM, String(year));
  return `?${params}`;
};

/** `search` without the review param ("" when nothing else is left). */
export const withoutReview = (search: string): string => {
  const params = new URLSearchParams(search);
  params.delete(REVIEW_PARAM);
  const rest = params.toString();
  return rest ? `?${rest}` : "";
};

/** The year a search asks to open, or null. */
export const reviewYearIn = (search: string): number | null => {
  const raw = new URLSearchParams(search).get(REVIEW_PARAM);
  return raw && /^\d{4}$/.test(raw) ? Number(raw) : null;
};

/** Where the review was opened from, from router state; a plain link otherwise. */
export const reviewFrom = (state: unknown): YearReviewFrom => {
  const from = (state as Partial<ReviewLinkState> | null)?.reviewFrom;
  return from === "stats" || from === "popup" ? from : "link";
};
