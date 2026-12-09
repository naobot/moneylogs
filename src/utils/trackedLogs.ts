/**
 * Tracked logs: each person decides, per financial log, whether it "counts toward their
 * algorithm". Every log is tracked until they turn it off; the ones they've turned off
 * are kept on their user doc as `untrackedLogs: { [ledgerId]: Timestamp }`.
 *
 * An untracked log is invisible to the budget buddy and the year in review: no buddy (and
 * no month review) on its page, no no-spend check there, its spending doesn't grade luck,
 * its entries earn no knick-knack roll and don't undo a no-spend day, and it's left out of
 * the year in review. The server reads the same map (functions/src/trackedLogs.ts).
 * Social logs have no such setting.
 */

type Stamp = { seconds?: number; toMillis?: () => number } | null | undefined;

export type UntrackedLogsMap = Record<string, Stamp>;

type WithUntracked = { untrackedLogs?: UntrackedLogsMap } | null | undefined;

/** Whether `logId` counts for this user. Signed out (no user), everything does. */
export const isTracked = (user: WithUntracked, logId: string): boolean =>
  !user?.untrackedLogs || !(logId in user.untrackedLogs);

/** Of `logIds`, the ones this user tracks, in the same order. */
export const trackedOnly = <T extends string | { id: string }>(
  user: WithUntracked,
  logs: ReadonlyArray<T>,
): T[] => logs.filter((l) => isTracked(user, typeof l === "string" ? l : l.id));

/** "all tracked", "2 of 3 tracked", "none tracked": the /me tracking section's summary. */
export const trackingSummary = (user: WithUntracked, logIds: ReadonlyArray<string>): string => {
  const tracked = trackedOnly(user, logIds).length;
  if (logIds.length === 0) return "no financial logs yet";
  if (tracked === logIds.length) return "all tracked";
  if (tracked === 0) return "none tracked";
  return `${tracked} of ${logIds.length} tracked`;
};
