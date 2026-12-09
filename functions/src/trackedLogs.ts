import type { Firestore } from "firebase-admin/firestore";

/**
 * Tracked logs (src/utils/trackedLogs.ts): each person decides, per financial log, whether
 * it "counts toward their algorithm". Every log is tracked until they say otherwise; the
 * ones they've turned off are kept on their user doc as `untrackedLogs: { [ledgerId]: Timestamp }`.
 *
 * An untracked log is invisible to the budget buddy and the year in review: its spending
 * doesn't grade luck, its entries earn no knick-knack roll and don't undo a no-spend day,
 * and it's left out of the review and of the count that decides whether to offer one.
 * Check-ins (and their coins) still count: any visit is a check-in anyway.
 */
export const untrackedLogIds = (
  userData: { untrackedLogs?: unknown } | undefined | null,
): Set<string> => {
  const map = userData?.untrackedLogs;
  return new Set(map && typeof map === "object" ? Object.keys(map) : []);
};

/** Whether the person behind `userData` lets `ledgerId` count. */
export const tracksLog = (
  userData: { untrackedLogs?: unknown } | undefined | null,
  ledgerId: string,
): boolean => !untrackedLogIds(userData).has(ledgerId);

/** Whether user doc `userDocId` lets `ledgerId` count (one read). Unknown users count it. */
export const userTracksLog = async (
  db: Firestore,
  userDocId: string,
  ledgerId: string,
): Promise<boolean> =>
  tracksLog((await db.collection("users").doc(userDocId).get()).data(), ledgerId);
