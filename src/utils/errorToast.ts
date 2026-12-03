import { classifyErrorMessage } from "@/utils/errorNoise";

// A caught error (reportError) shows the user a generic toast, so a failed action never
// fails silently. Call sites that already explain the failure in their own error toast
// win: the generic one waits a moment and stands down if an error toast was shown
// around the same time. One generic toast covers a burst of failures.

export const CAUGHT_ERROR_MESSAGE = "Something went wrong. Please try again.";

/** How long the generic toast waits for the call site's own error toast. */
export const SETTLE_MS = 300;
/** At most one generic toast in this window. */
export const BURST_MS = 5000;

type ShowToast = (message: string) => void;

let show: ShowToast | null = null;
let lastErrorToastAt = -Infinity;
let lastGenericAt = -Infinity;
let pending = false;

/** Wire up the app's toast (App.tsx). Before this, caught errors only reach Sentry. */
export const registerErrorToast = (showToast: ShowToast | null) => {
  show = showToast;
};

/** Called by the toast hook whenever any error toast is shown. */
export const noteErrorToastShown = () => {
  lastErrorToastAt = Date.now();
};

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : typeof error === "string" ? error : "";

/** Show the generic toast for a caught error, unless it's noise or already explained. */
export const toastCaughtError = (error: unknown) => {
  if (!show || pending) return;
  if (classifyErrorMessage(messageOf(error))) return;
  const reportedAt = Date.now();
  if (reportedAt - lastGenericAt < BURST_MS) return;
  pending = true;
  setTimeout(() => {
    pending = false;
    // The call site showed its own error toast just before or after reporting.
    if (lastErrorToastAt >= reportedAt - SETTLE_MS) return;
    lastGenericAt = Date.now();
    show?.(CAUGHT_ERROR_MESSAGE);
  }, SETTLE_MS);
};

/** Test-only: forget timings between tests. */
export const resetErrorToastForTests = () => {
  show = null;
  lastErrorToastAt = -Infinity;
  lastGenericAt = -Infinity;
  pending = false;
};
