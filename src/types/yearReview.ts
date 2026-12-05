import type { YearReview as ServerYearReview } from "../../functions/src/yearReviewPlan";

export type {
  ReviewCategory,
  ReviewFriend,
  ReviewHabit,
  ReviewSharedLog,
} from "../../functions/src/yearReviewPlan";

/**
 * A person's year in review, as getYearReview returns it: built server-side from all of
 * their own entries in the year (functions/src/yearReviewPlan.ts), with when it was built.
 */
export type YearReview = ServerYearReview & { final: boolean; computedAtMs: number };
