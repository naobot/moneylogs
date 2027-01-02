/**
 * Goal circles: a few friends holding each other to their goals. Pure rules shared by the
 * client and the circle callables (circles.ts), free of the SDK so the root Vitest suite
 * runs them.
 *
 * A circle (circles/{circleId}) has a theme name, one period and a check-in rhythm. Each
 * member brings their own private goal, on their own log, for the circle's period: one
 * they already have with exactly those days, or a new one. Goals and circles are separate:
 * a goal needs no circle, and one goal may be in several circles with the same days. The
 * goal doc (users/{userDocId}/goals/{goalId}) lists them in `circleIds`, and each circle keeps a
 * member doc (circles/{id}/members/{userDocId}) with what the others may see: the label
 * the member wrote, the share of their limit spent as a whole percentage, and their last
 * check-in. Never an amount, currency, log, category or keyword.
 *
 * Talk lives in circles/{id}/messages: text, check-ins ("how's it going?": a mood and an
 * optional line) and cheers, written by members under the rules. Invites are server-only,
 * at circles/{id}/circleInvites/{userDocId}.
 *
 * In code a member's "how's it going?" is a circle check-in; "check-in" alone already
 * means the daily visit that feeds streaks and coins (checkIn.ts).
 */

import {
  daysBetween,
  earliestGoalStart,
  goalPeriodError,
  GoalError,
  GoalInput,
  GoalPeriod,
  GoalPeriodKind,
  goalMonths,
  GoalScope,
  GoalState,
  GoalStatus,
  GoalTarget,
  isGoalDay,
  validateGoal,
} from "./goalPlan";

/** The most people in one circle, its creator included. */
export const MAX_CIRCLE_MEMBERS = 8;
/** The most circles one person may be in at a time (ended ones don't count). */
export const MAX_OPEN_CIRCLES = 10;
export const MAX_CIRCLE_TITLE = 40;
export const MAX_CIRCLE_LABEL = 40;
/** Longest text message, or line on a check-in. */
export const MAX_CIRCLE_MESSAGE = 280;
/** A talk photo's longest side once the client has resized it, and its size cap. */
export const MAX_CIRCLE_PHOTO_SIDE = 1600;
export const MAX_CIRCLE_PHOTO_BYTES = 2 * 1024 * 1024;
/**
 * What the talk's photos may take up, checked as each lands (circlePhotos.ts): storage.rules
 * can weigh one file but can't count them, and the bucket is shared with the logs' photos.
 * Per person per circle per UTC day, and per circle over its whole life (deleted photos
 * still count: it bounds what was sent, not what's kept).
 */
export const MAX_CIRCLE_PHOTOS_PER_DAY = 20;
export const MAX_CIRCLE_PHOTO_TOTAL_BYTES = 250 * 1024 * 1024;

/** Whether anyone left between two versions of a circle: a uid in `before` gone from `after`. */
export const someoneLeft = (before: unknown, after: unknown): boolean => {
  const now = new Set(Array.isArray(after) ? after : []);
  return Array.isArray(before) && before.some((uid) => !now.has(uid));
};

/** circles/{id}/photoUsage/{doc}: server-only tallies behind the limits above. */
export type CirclePhotoUsage = {
  /** Per person: "YYYY-MM-DD" (UTC) their count is for. */
  day?: string;
  count?: number;
  /** The circle's total ("total" doc). */
  bytes?: number;
};

/**
 * Whether a photo of `size` bytes that `uid` just sent on `day` may stay, given the
 * tallies so far, and the tallies to keep: a photo over a limit is deleted and not counted.
 */
export const admitCirclePhoto = (
  mine: CirclePhotoUsage | undefined,
  total: CirclePhotoUsage | undefined,
  size: number,
  day: string,
): { ok: boolean; mine: Required<Pick<CirclePhotoUsage, "day" | "count">>; bytes: number } => {
  const count = mine?.day === day ? (mine.count ?? 0) : 0;
  const bytes = total?.bytes ?? 0;
  const ok =
    count < MAX_CIRCLE_PHOTOS_PER_DAY &&
    bytes + size <= MAX_CIRCLE_PHOTO_TOTAL_BYTES &&
    size <= MAX_CIRCLE_PHOTO_BYTES;
  return ok
    ? { ok, mine: { day, count: count + 1 }, bytes: bytes + size }
    : { ok, mine: { day, count }, bytes };
};

/**
 * A photo in the talk: where it is in Storage (circles/{circleId}/{uid}/{file}, readable
 * by the circle's members: storage.rules) and its size, so the talk can hold its place
 * before it loads. No download link is stored: members ask Storage for one, so a link a
 * moderator revokes stays revoked and comes back with a restore.
 */
export type CirclePhoto = { path: string; width: number; height: number };

/**
 * circles/{circleId}/{uid}/{name}.jpg: always a JPEG, as the client re-encodes every photo
 * (which also drops its EXIF, a phone photo's location included). Repeated in
 * firestore.rules and storage.rules.
 */
export const CIRCLE_PHOTO_PATH = /^circles\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\.jpg$/;

/** The folder of one circle's talk photos. */
export const circlePhotoPrefix = (circleId: string) => `circles/${circleId}/`;

/** A message's photo path, if it has a well-formed one. */
export const circlePhotoPath = (message: { image?: unknown } | undefined): string | null => {
  const path = (message?.image as { path?: unknown } | undefined)?.path;
  return typeof path === "string" && CIRCLE_PHOTO_PATH.test(path) ? path : null;
};

/** Friends per invite call: a circle never holds more than this besides the inviter. */
export const MAX_CIRCLE_INVITES_PER_CALL = MAX_CIRCLE_MEMBERS - 1;

/**
 * How a member is doing, from best to worst. Only the key is stored; the faces and words
 * are the client's (src/features/circles). The keys are repeated in firestore.rules
 * (circle messages and members), which a test keeps in step.
 */
export const CIRCLE_MOODS = ["great", "good", "soso", "wobbly", "rough"] as const;
export type CircleMood = (typeof CIRCLE_MOODS)[number];
export const isCircleMood = (v: unknown): v is CircleMood =>
  typeof v === "string" && (CIRCLE_MOODS as readonly string[]).includes(v);

/** daily: every day. weekly: on `weekday`, 1 (Monday) to 7 (Sunday) as ISO counts them. */
export type CircleRhythm = "daily" | "weekly";

export type CircleInput = {
  title: string;
  period: GoalPeriod;
  rhythm: CircleRhythm;
  /** Weekly circles only. */
  weekday?: number;
};

/** circles/{circleId}. Written only by the circle callables. */
export type CircleDoc = CircleInput & {
  /** Members' auth uids, for the rules and list queries. */
  memberUids: string[];
  /** Members' user doc ids, in the same order as memberUids. */
  members: string[];
  /** The creator's user doc id. Only they may rename it. */
  createdBy: string;
  /**
   * True until the talk is cleared (circleNotify.ts clearEndedCircleTalk), so the
   * clean-up finds every circle due however late it runs. Circles made before it
   * existed lack it and are caught by the window query instead.
   */
  talkKept?: true;
};

/** circles/{id}/members/{userDocId}: what the others see of one member. */
export type CircleMemberDoc = {
  userDocId: string;
  uid: string;
  /** The member's own words for their goal, e.g. "less eating out". */
  label: string;
  /** The member's goal, private: only the server reads it through this. */
  goalId: string;
  /** Spent ÷ limit as a whole percentage; null until there's a limit to measure by. */
  share: number | null;
  /** The last "how's it going?". */
  lastCheckIn?: { mood: CircleMood; day: string };
  /** How their goal came out, once it's closed (goals.ts closeDueGoal). */
  outcome?: GoalStatus;
  /** They've muted the circle: no talk notes or check-in reminders (circleNotify.ts). */
  muted?: boolean;
};

/**
 * text: up to MAX_CIRCLE_MESSAGE characters, and/or a photo (CirclePhoto). checkIn: a mood and an optional line. cheer:
 * a preset cheer (src/features/nudges/cheers.ts) to one member, or to "all".
 */
export type CircleMessageKind = "text" | "checkIn" | "cheer";

/** The goal a member brings: a goal without its days, which are the circle's. */
export type CircleGoalInput = {
  ledgerId: string;
  scope: GoalScope;
  currency: string;
  target: GoalTarget;
};

/** What someone brings into a circle: a new goal, or one of theirs (by id) with its days. */
export type CircleGoalChoice =
  | { kind: "new"; goal: CircleGoalInput }
  | { kind: "existing"; goalId: string };

/**
 * The circles a goal is in. `circleIds` since goals and circles were made separate;
 * goals from before then have one `circleId`, kept until the goal is linked again or leaves
 * (so an older functions revision, after a rollback, still finds it). Both together count as
 * one list, so a legacy circle is never read past.
 */
export const goalCircleIds = (goal: { circleIds?: unknown; circleId?: unknown }): string[] => {
  const ids = Array.isArray(goal.circleIds)
    ? goal.circleIds.filter((id): id is string => typeof id === "string" && !!id)
    : [];
  const legacy = typeof goal.circleId === "string" && goal.circleId ? goal.circleId : null;
  return legacy && !ids.includes(legacy) ? [legacy, ...ids] : ids;
};

// ---- parsing ----------------------------------------------------------------------------

const DOC_ID = /^[A-Za-z0-9_-]{1,128}$/;
const PERIOD_KINDS: readonly GoalPeriodKind[] = ["month", "quarter", "year", "rest", "custom"];

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object";
export const isDocId = (v: unknown): v is string => typeof v === "string" && DOC_ID.test(v);

/** A name or label, trimmed with runs of spaces collapsed; null if empty or too long. */
export const cleanText = (v: unknown, max: number): string | null => {
  if (typeof v !== "string") return null;
  const text = v.replace(/\s+/g, " ").trim();
  return text && text.length <= max ? text : null;
};

const parsePeriod = (v: unknown): GoalPeriod | null => {
  if (!isRecord(v)) return null;
  const { kind, start, end } = v;
  if (!PERIOD_KINDS.includes(kind as GoalPeriodKind)) return null;
  if (!isGoalDay(start) || !isGoalDay(end)) return null;
  return { kind: kind as GoalPeriodKind, start, end };
};

const parseScope = (v: unknown): GoalScope | null => {
  if (!isRecord(v)) return null;
  if (v.kind === "total") {
    if (v.everydayOnly !== undefined && typeof v.everydayOnly !== "boolean") return null;
    return v.everydayOnly ? { kind: "total", everydayOnly: true } : { kind: "total" };
  }
  if (v.kind === "categories") {
    const ids = v.categoryIds;
    if (!Array.isArray(ids) || !ids.every((id) => typeof id === "string" && id)) return null;
    return { kind: "categories", categoryIds: ids as string[] };
  }
  if (v.kind === "keyword") {
    return typeof v.query === "string" ? { kind: "keyword", query: v.query.trim() } : null;
  }
  return null;
};

const parseTarget = (v: unknown): GoalTarget | null => {
  if (!isRecord(v)) return null;
  if (v.kind === "amount" && typeof v.amount === "number") {
    return { kind: "amount", amount: v.amount };
  }
  if (
    v.kind === "relative" &&
    typeof v.percent === "number" &&
    (v.baseline === "previous" || v.baseline === "lastYear")
  ) {
    return { kind: "relative", percent: v.percent, baseline: v.baseline };
  }
  return null;
};

/** The goal a member brings, or null if malformed (validateGoal checks the rest). */
export const parseCircleGoal = (v: unknown): CircleGoalInput | null => {
  if (!isRecord(v)) return null;
  const scope = parseScope(v.scope);
  const target = parseTarget(v.target);
  if (!isDocId(v.ledgerId) || typeof v.currency !== "string" || !scope || !target) return null;
  return { ledgerId: v.ledgerId, scope, currency: v.currency, target };
};

/** `goal: {...}` for a new goal, or `goalId` for one of theirs; not both. */
const parseGoalChoice = (data: Record<string, unknown>): CircleGoalChoice | null => {
  if (data.goalId !== undefined) {
    return data.goal === undefined && isDocId(data.goalId)
      ? { kind: "existing", goalId: data.goalId }
      : null;
  }
  const goal = parseCircleGoal(data.goal);
  return goal ? { kind: "new", goal } : null;
};

const parseFriendIds = (v: unknown): string[] | null => {
  if (v === undefined) return [];
  if (!Array.isArray(v) || !v.every(isDocId)) return null;
  const unique = [...new Set(v)];
  return unique.length <= MAX_CIRCLE_INVITES_PER_CALL ? unique : null;
};

export type CreateCircleRequest = {
  circle: CircleInput;
  goal: CircleGoalChoice;
  label: string;
  friendIds: string[];
};

/** createCircle's `{ title, period, rhythm, weekday?, goal | goalId, label, friendIds? }`. */
export const parseCreateCircle = (data: unknown): CreateCircleRequest | null => {
  if (!isRecord(data)) return null;
  const title = cleanText(data.title, MAX_CIRCLE_TITLE);
  const label = cleanText(data.label, MAX_CIRCLE_LABEL);
  const period = parsePeriod(data.period);
  const goal = parseGoalChoice(data);
  const friendIds = parseFriendIds(data.friendIds);
  const rhythm = data.rhythm;
  if (!title || !label || !period || !goal || !friendIds) return null;
  if (rhythm === "daily") {
    if (data.weekday !== undefined) return null;
    return { circle: { title, period, rhythm }, goal, label, friendIds };
  }
  if (rhythm !== "weekly" || !isWeekday(data.weekday)) return null;
  return { circle: { title, period, rhythm, weekday: data.weekday }, goal, label, friendIds };
};

/** joinCircle's `{ circleId, goal | goalId, label }`. */
export const parseJoinCircle = (
  data: unknown,
): { circleId: string; goal: CircleGoalChoice; label: string } | null => {
  if (!isRecord(data) || !isDocId(data.circleId)) return null;
  const goal = parseGoalChoice(data);
  const label = cleanText(data.label, MAX_CIRCLE_LABEL);
  return goal && label ? { circleId: data.circleId, goal, label } : null;
};

/** inviteToCircle's `{ circleId, friendIds }`, at least one. */
export const parseCircleInvite = (
  data: unknown,
): { circleId: string; friendIds: string[] } | null => {
  if (!isRecord(data) || !isDocId(data.circleId)) return null;
  const friendIds = parseFriendIds(data.friendIds);
  return friendIds?.length ? { circleId: data.circleId, friendIds } : null;
};

/** renameCircle's `{ circleId, title }`. */
export const parseRenameCircle = (data: unknown): { circleId: string; title: string } | null => {
  if (!isRecord(data) || !isDocId(data.circleId)) return null;
  const title = cleanText(data.title, MAX_CIRCLE_TITLE);
  return title ? { circleId: data.circleId, title } : null;
};

/** `{ circleId }` alone (leave, decline, preview). */
export const parseCircleRef = (data: unknown): { circleId: string } | null =>
  isRecord(data) && isDocId(data.circleId) ? { circleId: data.circleId } : null;

// ---- validation -------------------------------------------------------------------------

export type CircleError =
  | GoalError
  | "title"
  | "rhythm"
  | "ended"
  | "full"
  | "tooMany"
  | "goalGone"
  | "goalDays"
  | "goalLinked";

const isWeekday = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 7;

/**
 * What's wrong with a new circle, or null. Its period follows a new goal's rules (it
 * becomes the creator's goal's period).
 */
export const validateCircle = (circle: CircleInput, today: string): CircleError | null => {
  if (!cleanText(circle.title, MAX_CIRCLE_TITLE)) return "title";
  if (circle.rhythm === "weekly" ? !isWeekday(circle.weekday) : circle.rhythm !== "daily")
    return "rhythm";
  return goalPeriodError(circle.period, today, { isNew: true });
};

/** A member's goal: what they set, for the circle's days. */
export const circleGoal = (goal: CircleGoalInput, period: GoalPeriod): GoalInput => ({
  ledgerId: goal.ledgerId,
  scope: goal.scope,
  currency: goal.currency,
  period: { kind: period.kind, start: period.start, end: period.end },
  target: goal.target,
});

/**
 * Whether someone may still join, on their own `today`: until the circle's last day.
 * Their goal then runs for the circle's whole period, so what they spent before joining
 * counts too. That's fine for any start but one partway into an earlier month, which the
 * month summaries can't split (a new goal can't start before this month for the same
 * reason): a circle like that is closed to new members once its first month is over.
 */
export const joinError = (period: GoalPeriod, today: string): CircleError | null => {
  if (period.end < today) return "ended";
  if (period.start < earliestGoalStart(today) && !period.start.endsWith("-01")) return "ended";
  return null;
};

/** What's wrong with the goal someone brings into a circle, or null. */
export const validateCircleGoal = (
  goal: CircleGoalInput,
  period: GoalPeriod,
  today: string,
  { joining }: { joining: boolean },
): CircleError | null =>
  // The circle's period was checked when it was made; joining only needs joinError.
  validateGoal(circleGoal(goal, period), today, { isNew: !joining });

/**
 * Whether one of your goals can go into this circle, or why not: it's gone or closed
 * (goalGone), its days aren't exactly the circle's (goalDays), or it's in it already
 * (goalLinked). Its owner and log are checked against the database.
 */
export const linkError = (
  goal: { period?: GoalPeriod; result?: unknown; circleIds?: unknown; circleId?: unknown } | null,
  circleId: string | null,
  period: GoalPeriod,
): CircleError | null => {
  if (!goal || goal.result !== undefined || !goal.period) return "goalGone";
  if (!samePeriod(goal.period, period)) return "goalDays";
  if (circleId && goalCircleIds(goal).includes(circleId)) return "goalLinked";
  return null;
};

/**
 * The same days, however each was picked: "next month" and "my own dates" for 1–31 Jan
 * match. The kind doesn't matter here: a goal keeps its own period (a percentage's
 * baseline comes from it), and a circle reads only its start and end.
 */
export const samePeriod = (
  a: Pick<GoalPeriod, "start" | "end">,
  b: Pick<GoalPeriod, "start" | "end">,
) => a.start === b.start && a.end === b.end;

/** Circles still running or yet to start, on `today`. */
export const openCircleCount = (
  periods: ReadonlyArray<Pick<GoalPeriod, "end">>,
  today: string,
): number => periods.filter((p) => p.end >= today).length;

// ---- what others see --------------------------------------------------------------------

/**
 * A member's share for the mirror: spent ÷ limit as a whole percentage (never an amount),
 * or null with no limit yet (a relative goal whose baseline isn't settled or is empty).
 */
export const circleShare = (spent: number, limit: number | null): number | null => {
  if (limit === null || !(limit > 0) || !isFinite(spent)) return null;
  return Math.max(0, Math.round((spent / limit) * 100));
};

/**
 * On track, ahead of pace or over, from a member's share and the circle's days alone, so
 * the viewer works it out and the mirror needn't be rewritten every day. Matches
 * goalProgress: "ahead" is spending faster than the days go by.
 */
export const circleMemberState = (
  share: number | null,
  period: GoalPeriod,
  today: string,
): GoalState => {
  if (share === null) return "onTrack";
  if (share > 100) return "over";
  if (today < period.start || today > period.end) return "onTrack";
  const elapsed = daysBetween(period.start, today) / daysBetween(period.start, period.end);
  return share / 100 > elapsed ? "ahead" : "onTrack";
};

/** How far through the period `today` is, today included, as a whole percentage. */
export const circlePace = (period: GoalPeriod, today: string): number => {
  if (today < period.start) return 0;
  if (today > period.end) return 100;
  return Math.round(
    (daysBetween(period.start, today) / daysBetween(period.start, period.end)) * 100,
  );
};

/**
 * Whether a month's summary bears on a goal's share: a month of its days, or of the
 * period a percentage compares with.
 */
export const monthBearsOn = (goal: Pick<GoalInput, "period" | "target">, month: string): boolean =>
  goalMonths(goal).includes(month);

type GoalFields = Partial<
  Record<
    "ledgerId" | "scope" | "currency" | "period" | "target" | "circleId" | "circleIds",
    unknown
  >
>;

/** Whether a goal's own settings (or its circles) changed, so its share needs working out again. */
export const goalInputChanged = (before: GoalFields | undefined, after: GoalFields): boolean => {
  if (!before) return true;
  const keys = ["ledgerId", "scope", "currency", "period", "target"] as const;
  if (keys.some((k) => stableJson(before[k]) !== stableJson(after[k]))) return true;
  // Only joining a circle needs a share written; leaving one (or the backfill moving
  // circleId into circleIds) leaves the others' as they are.
  const had = new Set(goalCircleIds(before));
  return goalCircleIds(after).some((id) => !had.has(id));
};

/** JSON with object keys sorted, so maps compare by content (Firestore doesn't keep key order). */
const stableJson = (v: unknown): string =>
  JSON.stringify(v, (_, x) =>
    x && typeof x === "object" && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b)))
      : x,
  ) ?? "undefined";

// ---- check-ins --------------------------------------------------------------------------

/** 1 (Monday) to 7 (Sunday) for a "YYYY-MM-DD" day. */
export const isoWeekday = (day: string): number => {
  const d = new Date(`${day}T00:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
};

/** Whether "how's it going?" is asked on `today` (the member's own day). */
export const checkInDue = (
  circle: Pick<CircleInput, "rhythm" | "weekday" | "period">,
  today: string,
): boolean => {
  if (today < circle.period.start || today > circle.period.end) return false;
  return circle.rhythm === "daily" || isoWeekday(today) === circle.weekday;
};

// ---- ids --------------------------------------------------------------------------------

/** One invite notification per circle in each inbox; inviting again replaces it. */
export const circleInviteNotificationId = (circleId: string) => `circle_invite_${circleId}`;
