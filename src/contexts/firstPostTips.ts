/** The device flag the tips used before they were recorded on the user doc. Still honoured. */
export const LEGACY_TUTORIAL_KEY = "ML__tutorial_complete";

type TipsUser = {
  onboardingPending?: boolean;
  tutorials?: { firstPost?: unknown };
};

/**
 * Whether the social-log "first post" tips may show: a signed-in user, past the welcome
 * wizard, who hasn't had them yet on any device (tutorials.firstPost) or on this one
 * (the legacy device flag). Never while the user doc is still loading.
 */
export const shouldShowFirstPostTips = ({
  user,
  legacyDone,
}: {
  user: TipsUser | undefined;
  legacyDone: boolean;
}): boolean => !!user && !user.onboardingPending && !user.tutorials?.firstPost && !legacyDone;
