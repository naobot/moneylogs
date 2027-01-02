import type { IconType } from "@/components/Icon";
import type { CircleMessage, CircleMood } from "@/types/circle";
import { cheerText } from "@/features/nudges/cheers";
import { CIRCLE_MOODS } from "../../../functions/src/circlePlan";

/**
 * How a member is doing, as a face and a word (S17-circles.md). Plain horizontal
 * kaomoji: round faces with dot eyes where only the mouth changes, kept well apart from
 * the budget buddy's cat faces (no ω, ฅ, whiskers or ears). Keys are CIRCLE_MOODS.
 */
export const MOODS: Record<CircleMood, { face: string; word: string }> = {
  great: { face: "(≧▽≦)", word: "great" },
  good: { face: "(•‿•)", word: "good" },
  soso: { face: "(•_•)", word: "so-so" },
  wobbly: { face: "(•~•)", word: "wobbly" },
  rough: { face: "(T_T)", word: "rough" },
};

export const MOOD_ORDER: readonly CircleMood[] = CIRCLE_MOODS;

/**
 * Quick reactions on a message, as in the message sheet. Stored as these glyphs (as they
 * always have been, so older reactions still count) and drawn as pixel icons.
 */
export const CIRCLE_REACTIONS = ["♡", "☆", "(っ)", "✓"] as const;

/** Each quick reaction's pixel icon and its name for screen readers. */
export const REACTION_ICON: Record<string, { icon: IconType; label: string }> = {
  "♡": { icon: "heart", label: "heart" },
  "☆": { icon: "star", label: "star" },
  "(っ)": { icon: "handshake", label: "handshake" },
  "✓": { icon: "check", label: "check" },
};

/** How close together one person's messages run under a single "who · time". */
export const RUN_GAP_MS = 5 * 60 * 1000;

/**
 * Whether `cur` starts a new run, so shows "who · time": anything but a text message
 * from the same person, sent within RUN_GAP_MS of the one before it on the same day. A
 * photo always does: its "who · time" is where you tap to react to it.
 */
export const startsRun = (
  prev: CircleMessage | undefined,
  cur: CircleMessage,
  sameDay = true,
  now = Date.now(),
): boolean => {
  if (!prev || !sameDay || prev.kind !== "text" || cur.kind !== "text" || cur.image) return true;
  if (prev.authorDocId !== cur.authorDocId) return true;
  const a = prev.createdAt?.toMillis?.();
  if (a === undefined) return false;
  // Still waiting for its server time: it was sent just now.
  const b = cur.createdAt?.toMillis?.() ?? now;
  return b - a > RUN_GAP_MS;
};

/** "YYYY-MM-DD" of a message in `timezone`; null while its server time is pending. */
export const messageDay = (message: Pick<CircleMessage, "createdAt">, timezone?: string | null) => {
  const ms = message.createdAt?.toMillis?.();
  if (ms === undefined) return null;
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: timezone || undefined }).format(ms);
  } catch {
    return new Date(ms).toISOString().slice(0, 10);
  }
};

/** Oldest first; a message still waiting for its server time sorts last (it's newest). */
export const sortMessages = (messages: ReadonlyArray<CircleMessage>): CircleMessage[] =>
  [...messages].sort(
    (a, b) =>
      (a.createdAt?.toMillis?.() ?? Number.MAX_SAFE_INTEGER) -
      (b.createdAt?.toMillis?.() ?? Number.MAX_SAFE_INTEGER),
  );

export type LatestMood = { mood: CircleMood; day: string | null };

/** Each member's latest "how's it going?", by user doc id, from the loaded talk. */
export const latestMoods = (
  messages: ReadonlyArray<CircleMessage>,
  timezone?: string | null,
): Map<string, LatestMood> => {
  const out = new Map<string, LatestMood>();
  for (const m of sortMessages(messages)) {
    if (m.kind === "checkIn" && m.mood && MOODS[m.mood]) {
      out.set(m.authorDocId, { mood: m.mood, day: messageDay(m, timezone) });
    }
  }
  return out;
};

/** Whether `userDocId` has said how it's going on `today` already. */
export const checkedInOn = (
  messages: ReadonlyArray<CircleMessage>,
  userDocId: string,
  today: string,
  timezone?: string | null,
) =>
  messages.some(
    (m) =>
      m.kind === "checkIn" &&
      m.authorDocId === userDocId &&
      // Just posted: the server hasn't stamped it yet, so it's today's.
      (messageDay(m, timezone) ?? today) === today,
  );

export type FeedItem =
  | { kind: "day"; key: string; day: string }
  | { kind: "message"; key: string; message: CircleMessage; showWho: boolean };

/**
 * The talk, oldest first, with a divider before each new day; each message says whether
 * it starts a run (startsRun) and so shows who sent it.
 */
export const feedItems = (
  messages: ReadonlyArray<CircleMessage>,
  timezone?: string | null,
  today?: string,
): FeedItem[] => {
  const out: FeedItem[] = [];
  let last: string | null | undefined;
  let prev: CircleMessage | undefined;
  for (const m of sortMessages(messages)) {
    const day = messageDay(m, timezone) ?? today ?? null;
    const newDay = !!day && day !== last;
    if (newDay) out.push({ kind: "day", key: `day-${day}`, day });
    last = day;
    out.push({ kind: "message", key: m.id, message: m, showWho: startsRun(prev, m, !newDay) });
    prev = m;
  }
  return out;
};

/**
 * A message's reactions one by one (two hearts are two hearts: circles are small), in
 * CIRCLE_REACTIONS order, then any other, yours first among the same.
 */
export const reactionList = (reactions: CircleMessage["reactions"] | undefined, uid?: string) => {
  const order = (r: string) => {
    const i = (CIRCLE_REACTIONS as readonly string[]).indexOf(r);
    return i === -1 ? CIRCLE_REACTIONS.length : i;
  };
  return Object.entries(reactions ?? {})
    .map(([by, reaction]) => ({ by, reaction, mine: !!uid && by === uid }))
    .sort(
      (a, b) =>
        order(a.reaction) - order(b.reaction) ||
        a.reaction.localeCompare(b.reaction) ||
        Number(b.mine) - Number(a.mine) ||
        a.by.localeCompare(b.by),
    );
};

/** A cheer's words; a retired key reads as a plain cheer. */
export const cheerWords = (key: string | undefined) => cheerText(key) ?? "keep going";
