import { isPreviewBuild } from "@/features/ledger/split/intro/splitIntroRules";

/**
 * The one-time "goals" slides (2026-12): opened by themselves on Home for accounts from
 * before goals and goal circles shipped. Accounts made since have `tutorials.goalsIntro`
 * set at sign-up; they find goals in the menu and on Home.
 */
type IntroUser = {
  onboardingPending?: boolean;
  tutorials?: { goalsIntro?: unknown };
};

/**
 * Whether Home should open the slides by itself: once the welcome wizard is done, and
 * only if they've never opened. On a PR preview they open every time (see isPreviewBuild).
 */
export const shouldShowGoalsIntro = (
  user: IntroUser | null | undefined,
  pathname: string,
  preview: boolean = isPreviewBuild(),
): boolean =>
  !!user &&
  !user.onboardingPending &&
  pathname === "/dashboard" &&
  (preview || !user.tutorials?.goalsIntro);
