// Kept apart from moderationApi.ts (which loads Firebase), so hooks that only check an
// error don't pull the SDK into their tests.

/**
 * The server refused because one of you has blocked the other (functions/src/blocks.ts).
 * Expected, so not an error to report; the message stays vague on purpose.
 */
export const isUnavailableError = (err: unknown): boolean => {
  const e = err as { code?: string; details?: { reason?: unknown } } | null;
  return e?.code === "functions/permission-denied" && e.details?.reason === "unavailable";
};
