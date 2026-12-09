import type { Firestore } from "firebase-admin/firestore";

/**
 * Tracked logs (src/utils/trackedLogs.ts): each person decides, per financial log, whether
 * it "counts toward their algorithm". By default a log is tracked while it's active and
 * untracked once they archive it (users.archivedLogs). Their explicit choices, either way,
 * are kept on their user doc as `logTracking: { [ledgerId]: boolean }`: `false` keeps a
 * log untracked through archiving and unarchiving, `true` tracks an archived one.
 * Archiving clears a `true`, so archiving always untracks.
 *
 * An untracked log is invisible to the budget buddy and the year in review: its spending
 * doesn't grade luck, its entries earn no knick-knack roll and don't undo a no-spend day,
 * and it's left out of the review and of the count that decides whether to offer one.
 * Check-ins (and their coins) still count: any visit is a check-in anyway.
 */
type TrackingData = { logTracking?: unknown; archivedLogs?: unknown };

const asMap = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" ? (value as Record<string, unknown>) : {};

/** The logs `userData`'s person doesn't let count: chosen off, or archived and not chosen on. */
export const untrackedLogIds = (userData: TrackingData | undefined | null): Set<string> => {
  const choices = asMap(userData?.logTracking);
  const out = new Set<string>();
  for (const [id, choice] of Object.entries(choices)) if (choice === false) out.add(id);
  for (const id of Object.keys(asMap(userData?.archivedLogs))) {
    if (choices[id] !== true) out.add(id);
  }
  return out;
};

/** Whether the person behind `userData` lets `ledgerId` count. */
export const tracksLog = (userData: TrackingData | undefined | null, ledgerId: string): boolean =>
  !untrackedLogIds(userData).has(ledgerId);

/** Whether user doc `userDocId` lets `ledgerId` count (one read). Unknown users count it. */
export const userTracksLog = async (
  db: Firestore,
  userDocId: string,
  ledgerId: string,
): Promise<boolean> =>
  tracksLog((await db.collection("users").doc(userDocId).get()).data(), ledgerId);
