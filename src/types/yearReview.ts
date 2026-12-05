import type { YearReview as ServerYearReview } from "../../functions/src/yearReviewPlan";

export type { ReviewCategory, ReviewNote } from "../../functions/src/yearReviewPlan";

/**
 * A person's year in review, as getYearReview returns it: built server-side from all of
 * their own entries in the year (functions/src/yearReviewPlan.ts), with when it was built.
 */
export type YearReview = ServerYearReview & { final: boolean; computedAtMs: number };
