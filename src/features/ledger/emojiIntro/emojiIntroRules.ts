/**
 * Category emoji announcement: a one-time pop-up on a financial log for people who had
 * an account before categories could carry an emoji. Accounts made since start with
 * `tutorials.categoryEmojiIntro` already set (useRegisterNewUser), since their logs come
 * with emoji from the start.
 */
type IntroUser = {
  onboardingPending?: boolean;
  tutorials?: { categoryEmojiIntro?: unknown };
};

/** Whether this person still has the announcement to see (on any device). */
export const shouldShowCategoryEmojiIntro = (user: IntroUser | null | undefined): boolean =>
  !!user && !user.onboardingPending && !user.tutorials?.categoryEmojiIntro;
