import { isPreviewBuild } from "../split/intro/splitIntroRules";

/**
 * The one-time "one-offs" slides (2026-12): opened by themselves on Home for accounts from
 * before one-offs shipped. Accounts made since have `tutorials.oneOffIntro` set at sign-up;
 * they meet one-offs through the [1×] button and its badge's "?".
 */
type IntroUser = {
  onboardingPending?: boolean;
  tutorials?: { oneOffIntro?: unknown };
};

/**
 * Whether Home should open the slides by itself: once the welcome wizard is done, and
 * only if they've never opened. On a PR preview they open every time (see isPreviewBuild).
 */
export const shouldShowOneOffIntro = (
  user: IntroUser | null | undefined,
  pathname: string,
  preview: boolean = isPreviewBuild(),
): boolean =>
  !!user &&
  !user.onboardingPending &&
  pathname === "/dashboard" &&
  (preview || !user.tutorials?.oneOffIntro);
