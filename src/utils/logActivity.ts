/**
 * Log-level activity: "what's new in this log since I last looked?"
 *
 * Ledgers: each user doc keeps `logLastViewedAt: { [logId]: Timestamp }`, stamped when the
 * user opens a log and again when they leave it. Home counts the entries other people
 * created after that moment.
 *
 * Social logs: Home counts each member's posts since the user last viewed *that member's*
 * log (`viewTracking.<logId>.<memberId>`), the same marker the in-log post bell reads
 * (utils/unread). Opening a social log doesn't mean reading everyone in it, so the
 * log-wide marker would hide posts the bell still shows as new.
 */
import { absoluteEnd, absoluteStart } from "./groupBoundaries";
import { isArchived, ArchivedLogsMap } from "./archivedLogs";
import dayjs from "./configuredDayjs";
import type { Dayjs } from "dayjs";
import type { Group } from "@/types/user";

/**
 * A stored marker. Firestore gives a Timestamp; the localStorage user cache gives a plain
 * `{ seconds, nanoseconds }`; a write still in flight reads back as `null`.
 */
export type VisitMarker = { seconds?: number; nanoseconds?: number; toMillis?: () => number };
export type LogLastViewedAtMap = Record<string, VisitMarker | null | undefined>;

/**
 * The marker in ms; `null` for a pending write (we just stamped it, the server time
 * hasn't come back yet); `undefined` when never stamped.
 */
export const markerMillis = (marker: VisitMarker | null | undefined): number | null | undefined => {
  if (marker === null) return null;
  if (!marker) return undefined;
  if (typeof marker.toMillis === "function") return marker.toMillis();
  if (typeof marker.seconds === "number") {
    return marker.seconds * 1000 + Math.floor((marker.nanoseconds ?? 0) / 1e6);
  }
  return undefined;
};

/** Don't rewrite a marker more often than this when (re)opening a log. */
export const STAMP_ON_OPEN_MIN_GAP_MS = 2 * 60 * 1000;
/** On leaving, skip only if we stamped moments ago (a quick bounce in and out). */
export const STAMP_ON_LEAVE_MIN_GAP_MS = 10 * 1000;

/**
 * Whether to write a fresh marker. `lastStampMs` is the most recent known stamp: the
 * stored marker or one this tab just wrote, whichever is newer. A pending write (`null`)
 * counts as just stamped.
 */
export const shouldStampVisit = (
  lastStampMs: number | null | undefined,
  nowMs: number,
  minGapMs: number,
): boolean => {
  if (lastStampMs === null) return false;
  if (lastStampMs === undefined) return true;
  return nowMs - lastStampMs >= minGapMs;
};

/**
 * One count query. Social: one member's posts in a log, since the user last viewed that
 * member (`sinceMs` undefined: never viewed, so all of them). Financial: other people's
 * entries in a ledger since the user last opened it. Home sums them per log id.
 */
export type ActivityTarget =
  | { kind: "social"; id: string; authorId: string; sinceMs?: number }
  | { kind: "financial"; id: string; sinceMs: number };

type ViewTrackingMap = Record<
  string,
  Record<string, { lastViewedAt?: VisitMarker | null } | null | undefined> | undefined
>;

type ActivityUser =
  | {
      id?: string;
      logLastViewedAt?: LogLastViewedAtMap;
      viewTracking?: ViewTrackingMap;
      archivedLogs?: ArchivedLogsMap;
    }
  | null
  | undefined;

/**
 * What Home should count new activity for, and since when. Only logs that can still
 * receive posts (ongoing groups, all ledgers) and aren't archived.
 *
 * Social logs: one target per other member, from the user's view of that member — the
 * rule the in-log bell uses, so the two agree. A view still being written is skipped
 * (just read). Ledgers: visited before only, so nobody saw their whole history as "new"
 * the first time this shipped.
 */
export const logsToCount = ({
  groups,
  ledgers,
  user,
  now = dayjs(),
}: {
  groups: ReadonlyArray<Group>;
  ledgers: ReadonlyArray<{ id: string }>;
  user: ActivityUser;
  now?: Dayjs;
}): ActivityTarget[] => {
  const targets: ActivityTarget[] = [];
  if (!user?.id) return targets;

  for (const group of groups) {
    if (isArchived(user, group.id)) continue;
    if (absoluteStart(group).isAfter(now) || absoluteEnd(group).isBefore(now)) continue;
    const views = user.viewTracking?.[group.id];
    for (const member of group.members ?? []) {
      if (member.id === user.id) continue;
      const sinceMs = markerMillis(views?.[member.id]?.lastViewedAt);
      if (sinceMs === null) continue;
      targets.push({ kind: "social", id: group.id, authorId: member.id, sinceMs });
    }
  }
  for (const ledger of ledgers) {
    if (isArchived(user, ledger.id)) continue;
    const sinceMs = markerMillis(user.logLastViewedAt?.[ledger.id]);
    if (typeof sinceMs === "number") targets.push({ kind: "financial", id: ledger.id, sinceMs });
  }
  return targets;
};

/** "3 new posts", "1 new entry". */
export const formatNewCount = (count: number, kind: "social" | "financial"): string => {
  const noun = kind === "social" ? "post" : "entry";
  const plural = kind === "social" ? "posts" : "entries";
  return `${count} new ${count === 1 ? noun : plural}`;
};
