import {
  isReviewOpen,
  PROMPT_MIN_ENTRIES,
  promptYear,
  reviewOpensOn,
} from "../../functions/src/yearReviewPlan";

export { isReviewOpen, PROMPT_MIN_ENTRIES, promptYear, reviewOpensOn };

/** The latest year whose review is open on a local `today` ("YYYY-MM-DD"). */
export const openReviewYear = (today: string): number => {
  const year = Number(today.slice(0, 4));
  return isReviewOpen(year, today) ? year : year - 1;
};
