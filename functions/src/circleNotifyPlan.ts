/**
 * Goal circle notifications and upkeep: pure rules for circleNotify.ts, free of the SDK
 * for root Vitest.
 *
 * - circle_invite: one per circle in each invitee's inbox (circleInviteNotificationId),
 *   written with the invite and cleared when it's answered.
 * - circle_message: what's being said. The first message or check-in since you last read
 *   the circle's note is a new notification (so it's pushed); later ones update that
 *   same unread note (a count and the latest line), so a busy talk is one push, not
 *   twenty. Cheers say nothing of their own. Never from or to someone blocked either way,
 *   and not to anyone who has muted the circle.
 * - circle_checkin_due: on a check-in day, in the member's evening, if they haven't said
 *   how it's going yet. Once per circle and day.
 * - circle_ended: once every member's goal has closed, how the circle came out.
 *
 * The talk and any invites left are deleted CIRCLE_TALK_KEEP_DAYS after a circle ends;
 * the circle and its members' outcomes stay.
 */

import { dayIn } from "./knickknacks";
import { hourIn } from "./eveningReminderPlan";
import { isValidZone } from "./zones";
import { checkInDue, CircleInput, CircleMood } from "./circlePlan";
import type { GoalStatus } from "./goalPlan";

/** The local hour the check-in reminder goes out: 19:00, before the buddy's at 20:00. */
export const CIRCLE_REMINDER_HOUR = 19;
/** A late run still sends until this hour; after it the day is let go. */
export const CIRCLE_REMINDER_LAST_HOUR = 21;
/** Days the talk is kept after a circle's last day. */
export const CIRCLE_TALK_KEEP_DAYS = 30;
/** How far back the daily clean-up looks, so a few missed runs still catch up. */
export const CIRCLE_CLEANUP_WINDOW_DAYS = 7;
/** A message's start, in a notification. */
export const CIRCLE_EXCERPT_MAX = 120;

export const circleCheckInNotificationId = (circleId: string, day: string) =>
  `circle_checkin_${circleId}_${day}`;
export const circleEndedNotificationId = (circleId: string) => `circle_ended_${circleId}`;

const MOOD_WORDS: Record<CircleMood, string> = {
  great: "great",
  good: "good",
  soso: "so-so",
  wobbly: "wobbly",
  rough: "rough",
};

/** One line for a message in a notification: its text, a photo, or a check-in's mood and line. */
export const messageExcerpt = (message: {
  kind?: unknown;
  text?: unknown;
  mood?: unknown;
  image?: unknown;
}): string | null => {
  const text = typeof message.text === "string" ? message.text.replace(/\s+/g, " ").trim() : "";
  const cut = (s: string) =>
    s.length > CIRCLE_EXCERPT_MAX ? `${s.slice(0, CIRCLE_EXCERPT_MAX - 1).trimEnd()}…` : s;
  if (message.kind === "text") {
    const photo = !!message.image && typeof message.image === "object";
    if (photo) return cut(text ? `photo: ${text}` : "sent a photo");
    return text ? cut(text) : null;
  }
  if (message.kind === "checkIn") {
    const mood = MOOD_WORDS[message.mood as CircleMood];
    if (!mood) return null;
    return cut(text ? `feeling ${mood}: ${text}` : `feeling ${mood}`);
  }
  // Cheers land in the talk as one line and send nothing of their own.
  return null;
};

export type NoticeMember = { userDocId: string; muted?: unknown };

/** Who hears about a message: the other members, less the muted and anyone blocked either way. */
export const messageRecipients = (
  members: ReadonlyArray<NoticeMember>,
  authorDocId: string,
  blockedEitherWay: ReadonlySet<string>,
): string[] =>
  members
    .filter((m) => m.userDocId !== authorDocId && m.muted !== true)
    .map((m) => m.userDocId)
    .filter((id) => !blockedEitherWay.has(id));

/** Message ids a recipient's notice state remembers, to drop redelivered events. */
export const CIRCLE_NOTICE_SEEN_MAX = 30;

/** The ids a notice state remembers, as strings. */
const seenIds = (seen: unknown): string[] =>
  Array.isArray(seen) ? seen.filter((x): x is string => typeof x === "string") : [];

/** Whether this message was already counted for the recipient (a redelivered event). */
export const alreadyNoticed = (seen: unknown, messageId: string): boolean =>
  seenIds(seen).includes(messageId);

/** The remembered ids with this message added, newest first. */
export const rememberNoticed = (seen: unknown, messageId: string): string[] =>
  [messageId, ...seenIds(seen).filter((id) => id !== messageId)].slice(0, CIRCLE_NOTICE_SEEN_MAX);

export type UnreadCircleNote = {
  count?: unknown;
  actorId?: unknown;
  actorName?: unknown;
  actorIds?: unknown;
  excerpt?: unknown;
  messageId?: unknown;
  /** The shown message's time, in ms. */
  latestAt?: unknown;
};

export type CircleNoteFields = {
  fresh: boolean;
  count: number;
  actorId: string;
  actorName: string;
  actorIds: string[];
  excerpt: string;
  /** The message the excerpt is from, so removing it can clear the excerpt. */
  messageId: string;
  latestAt: number;
};

/**
 * What a message does to a recipient's circle_message note: a fresh one when there's no
 * unread note for the circle (it's pushed), or the unread note brought up to date (no
 * push). A message older than the one shown (a late delivery) only adds to the count, and
 * its author to `actorIds` (the distinct people it covers, the latest first).
 */
export const messageNotice = (
  unread: UnreadCircleNote | null,
  message: {
    messageId: string;
    authorDocId: string;
    authorName: string;
    excerpt: string;
    at: number;
  },
): CircleNoteFields => {
  const before = unread && typeof unread.count === "number" && unread.count > 0 ? unread.count : 0;
  const earlier = seenIds(unread?.actorIds);
  const shownAt = typeof unread?.latestAt === "number" ? unread.latestAt : -Infinity;
  const late =
    !!unread &&
    message.at < shownAt &&
    typeof unread.actorId === "string" &&
    typeof unread.actorName === "string" &&
    typeof unread.excerpt === "string" &&
    typeof unread.messageId === "string";
  if (late) {
    return {
      fresh: false,
      count: before + 1,
      actorId: unread.actorId as string,
      actorName: unread.actorName as string,
      actorIds: (earlier.includes(message.authorDocId)
        ? earlier
        : [...earlier, message.authorDocId]
      ).slice(0, 8),
      excerpt: unread.excerpt as string,
      messageId: unread.messageId as string,
      latestAt: shownAt,
    };
  }
  return {
    fresh: !unread,
    count: before + 1,
    actorId: message.authorDocId,
    actorName: message.authorName,
    actorIds: [message.authorDocId, ...earlier.filter((id) => id !== message.authorDocId)].slice(
      0,
      8,
    ),
    excerpt: message.excerpt,
    messageId: message.messageId,
    latestAt: message.at,
  };
};

export type ReminderMember = {
  muted?: unknown;
  outcome?: unknown;
  lastCheckIn?: { day?: unknown } | null;
};

/**
 * The member's day to remind for, or null. It has to be a check-in day of a circle that's
 * running, in their evening, they haven't said how it's going today, haven't muted it,
 * and their goal hasn't closed.
 */
export const checkInReminderDay = ({
  now,
  timezone,
  circle,
  member,
}: {
  now: number;
  timezone: unknown;
  circle: Pick<CircleInput, "rhythm" | "weekday" | "period">;
  member: ReminderMember;
}): string | null => {
  if (member.muted === true || member.outcome) return null;
  if (typeof timezone !== "string" || !timezone || !isValidZone(timezone)) return null;
  const hour = hourIn(now, timezone);
  if (hour < CIRCLE_REMINDER_HOUR || hour > CIRCLE_REMINDER_LAST_HOUR) return null;
  const today = dayIn(now, timezone);
  if (!checkInDue(circle, today)) return null;
  if (member.lastCheckIn?.day === today) return null;
  return today;
};

/** How a circle came out, once every member's goal has closed; null until then. */
export const circleOutcome = (
  members: ReadonlyArray<{ outcome?: unknown }>,
): { met: number; counted: number; total: number } | null => {
  if (!members.length || members.some((m) => !m.outcome)) return null;
  const outcomes = members.map((m) => m.outcome as GoalStatus);
  return {
    met: outcomes.filter((o) => o === "met").length,
    // A goal that ended with its log (void) isn't counted either way.
    counted: outcomes.filter((o) => o !== "void").length,
    total: members.length,
  };
};

/** "YYYY-MM-DD" `days` before `day`. */
export const daysBefore = (day: string, days: number): string => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
};

/**
 * The last days whose circles' talk is due to go today: circles that ended in
 * [from, to] have been over more than CIRCLE_TALK_KEEP_DAYS (and the window reaches back
 * CIRCLE_CLEANUP_WINDOW_DAYS more for missed runs).
 */
export const talkCleanupRange = (today: string): { from: string; to: string } => {
  const to = daysBefore(today, CIRCLE_TALK_KEEP_DAYS + 1);
  return { from: daysBefore(to, CIRCLE_CLEANUP_WINDOW_DAYS), to };
};

/**
 * Whether a circle's talk may be deleted today: a second check, apart from the
 * clean-up's query, so that a bad range can never clear a running or recent circle.
 * The circle must have a real last day, over CIRCLE_TALK_KEEP_DAYS before today.
 */
export const talkCleanupDue = (periodEnd: unknown, today: string): boolean => {
  if (typeof periodEnd !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(periodEnd)) return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) return false;
  const end = Date.parse(`${periodEnd}T00:00:00Z`);
  const now = Date.parse(`${today}T00:00:00Z`);
  if (!Number.isFinite(end) || !Number.isFinite(now)) return false;
  return (now - end) / 86_400_000 > CIRCLE_TALK_KEEP_DAYS;
};

/** The member's own day for a check-in's lastCheckIn (UTC without a usable zone). */
export const checkInDay = (atMs: number, timezone: unknown): string =>
  dayIn(atMs, typeof timezone === "string" && timezone && isValidZone(timezone) ? timezone : "UTC");
