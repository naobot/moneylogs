import { isArchived, ArchivedLogsMap } from "./archivedLogs";

/**
 * Tracked logs: each person decides, per financial log, whether it "counts toward their
 * algorithm". By default an active log is tracked and an archived one isn't. Their explicit
 * choices, either way, are kept on their user doc as `logTracking: { [ledgerId]: boolean }`:
 * `false` keeps a log untracked whether or not it's archived, `true` tracks an archived
 * one. Archiving clears a `true` (useUserQuery archiveLog), so archiving always untracks;
 * unarchiving brings tracking back unless they'd turned it off themselves.
 *
 * An untracked log is invisible to the budget buddy and the year in review: no buddy (and
 * no month review) on its page, no no-spend check there, its spending doesn't grade luck,
 * its entries earn no knick-knack roll and don't undo a no-spend day, and it's left out of
 * the year in review. The server reads the same fields (functions/src/trackedLogs.ts).
 * Social logs have no such setting.
 */

export type LogTrackingMap = Record<string, boolean>;

type WithTracking =
  | { logTracking?: LogTrackingMap; archivedLogs?: ArchivedLogsMap }
  | null
  | undefined;

/** The person's own choice for `logId`, if they've made one. */
export const trackingChoice = (user: WithTracking, logId: string): boolean | undefined => {
  const choice = user?.logTracking?.[logId];
  return typeof choice === "boolean" ? choice : undefined;
};

/** Whether `logId` counts for this user. Signed out (no user), everything does. */
export const isTracked = (user: WithTracking, logId: string): boolean =>
  trackingChoice(user, logId) ?? !isArchived(user, logId);

/**
 * What to store for a flip of the switch: nothing (`null`, the default) when it matches
 * what the log would be anyway, else the choice.
 */
export const trackingToStore = (archived: boolean, tracked: boolean): boolean | null =>
  tracked === !archived ? null : tracked;

/** Of `logIds`, the ones this user tracks, in the same order. */
export const trackedOnly = <T extends string | { id: string }>(
  user: WithTracking,
  logs: ReadonlyArray<T>,
): T[] => logs.filter((l) => isTracked(user, typeof l === "string" ? l : l.id));

/** "all tracked", "2 of 3 tracked", "none tracked": the /me tracking section's summary. */
export const trackingSummary = (user: WithTracking, logIds: ReadonlyArray<string>): string => {
  const tracked = trackedOnly(user, logIds).length;
  if (logIds.length === 0) return "no financial logs yet";
  if (tracked === logIds.length) return "all tracked";
  if (tracked === 0) return "none tracked";
  return `${tracked} of ${logIds.length} tracked`;
};
