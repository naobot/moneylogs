/**
 * The one-time "split costs" slides (2026-12, split costs epic): opened by itself on Home
 * for accounts from before splitting shipped. Accounts made since have
 * `tutorials.splitIntro` set at sign-up (the create wizard offers splitting, and Manage
 * links to the slides), so they never see it as news.
 */
type IntroUser = {
  onboardingPending?: boolean;
  tutorials?: { splitIntro?: unknown };
};

/**
 * A PR preview build (VITE_FIREBASE_ENV=preview, set by the preview workflow). Previews
 * share the production database, so there the slides open on every page load and are
 * never recorded: looking at a preview mustn't use up someone's one real showing.
 */
export const isPreviewBuild = (env: string | undefined = import.meta.env.VITE_FIREBASE_ENV) =>
  env === "preview";

/**
 * Whether Home should open the slides by itself: once the welcome wizard is done, and
 * only if they've never opened (ignored on a preview build).
 */
export const shouldShowSplitIntro = (
  user: IntroUser | null | undefined,
  pathname: string,
  preview: boolean = isPreviewBuild(),
): boolean =>
  !!user &&
  !user.onboardingPending &&
  pathname === "/dashboard" &&
  (preview || !user.tutorials?.splitIntro);
