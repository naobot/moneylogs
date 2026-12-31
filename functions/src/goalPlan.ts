/**
 * Goals: one-time spending targets over a period. Pure rules shared by the client (the
 * goals page, home) and the Cloud Functions that close goals. Free of the SDK, so they
 * run in the root Vitest suite.
 *
 * A goal is set on one log (users/{userDocId}/goals/{goalId}): it counts the log's total
 * or some of its categories, in one currency, from `start` to `end` (wall-clock
 * "YYYY-MM-DD" days, inclusive), against an amount or a percentage of an earlier period's
 * spending. Totals and categories read the log's derived month docs (ledgers/{id}/months);
 * a keyword goal counts the entries that match a search, as log search finds them
 * (entrySearchPlan.ts), so it reads the period's entries.
 *
 * What counts: spending net of refunds, as budgets count it. One-offs never count, nor do
 * payments (loans and paybacks) or income. A total goal may be "everyday only", leaving
 * out fixed costs (fixed categories, and sublogs' fixed parts). A category goal on a
 * sublog's line counts what the sublog spent outside its own fixed categories: the days
 * of a parent's month keep that part apart (SUBLOG_FIXED_LINE), so whole months take it
 * out too, and both measure the same thing.
 */

import { entryMatches, parseQuery, SearchableEntry } from "./entrySearchPlan";
import {
  isIncome,
  isOneOff,
  isPayment,
  spendingEffect,
  ONE_OFF_LINE,
  PAYMENTS_CATEGORY,
  INCOME_CATEGORY,
  SUBLOG_FIXED_LINE,
  everydayByCategory,
} from "./ledgerAggregate";

export type GoalScope =
  | { kind: "total"; everydayOnly?: boolean }
  | { kind: "categories"; categoryIds: string[] }
  /** Entries that match a log search (note, category, who logged it, …), operators too. */
  | { kind: "keyword"; query: string };

/**
 * month / quarter / year: one whole calendar period. rest: from the day it was set to the
 * end of a month or year. custom: any days.
 */
export type GoalPeriodKind = "month" | "quarter" | "year" | "rest" | "custom";

export type GoalPeriod = { kind: GoalPeriodKind; start: string; end: string };

/** What a relative target is a percentage of. */
export type GoalBaseline = "previous" | "lastYear";

export type GoalTarget =
  | { kind: "amount"; amount: number }
  | { kind: "relative"; percent: number; baseline: GoalBaseline };

/** What the person sets; the doc adds timestamps and, once it closes, its result. */
export type GoalInput = {
  ledgerId: string;
  scope: GoalScope;
  currency: string;
  period: GoalPeriod;
  target: GoalTarget;
};

export type GoalStatus = "met" | "missed" | "void";

/** Written by the server when the goal's period is over. */
/**
 * Why a goal ended void: its log is gone or no longer the person's ("log"), or a
 * relative goal's comparison period came to nothing, so there was no limit ("baseline").
 */
export type GoalVoidReason = "log" | "baseline";
export type GoalOutcome = {
  status: GoalStatus;
  spent: number;
  limit: number;
  /** Only on void. Absent on results written before it existed: read as "log". */
  voidReason?: GoalVoidReason;
};

/** Rules can't count docs, so this is the form's cap on open goals. */
export const MAX_OPEN_GOALS = 20;
/** Mirrors the goals rule in firestore.rules. */
export const MAX_GOAL_CATEGORIES = 30;
export const MAX_GOAL_KEYWORD_LENGTH = 100;
export const MAX_GOAL_PERCENT = 1000;
export const MAX_GOAL_AMOUNT = 1_000_000_000;
/** A custom period is at most this many days long, and ends at most this far ahead. */
export const MAX_GOAL_DAYS = 366;
export const MAX_GOAL_HORIZON_DAYS = 2 * 366;

// ---- days and months --------------------------------------------------------------------

const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const toUtc = (day: string) =>
  Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)));

const fromUtc = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export const isGoalDay = (day: unknown): day is string =>
  typeof day === "string" && DATE_RE.test(day) && fromUtc(toUtc(day)) === day;

export const addDays = (day: string, n: number): string => fromUtc(toUtc(day) + n * DAY_MS);

/** Days from `a` to `b`, inclusive of both: 1 when they're the same day. */
export const daysBetween = (a: string, b: string): number =>
  Math.round((toUtc(b) - toUtc(a)) / DAY_MS) + 1;

/** "2026-12" → shifted by `n` months. */
export const shiftMonthKey = (month: string, n: number): string => {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7)) - 1 + n;
  return fromUtc(Date.UTC(y, m, 1)).slice(0, 7);
};

export const daysInMonthKey = (month: string): number =>
  new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();

const lastDayOf = (month: string) => `${month}-${String(daysInMonthKey(month)).padStart(2, "0")}`;

/** The "YYYY-MM" months a range of days touches, in order. */
export const monthsOf = (start: string, end: string): string[] => {
  const out: string[] = [];
  for (let m = start.slice(0, 7); m <= end.slice(0, 7); m = shiftMonthKey(m, 1)) out.push(m);
  return out;
};

// ---- periods ----------------------------------------------------------------------------

export type GoalPreset =
  | "thisMonth"
  | "restOfMonth"
  | "nextMonth"
  | "thisQuarter"
  | "nextQuarter"
  | "thisYear"
  | "restOfYear"
  | "nextYear";

const quarterStart = (month: string) => {
  const m = Number(month.slice(5, 7));
  return `${month.slice(0, 4)}-${String(m - ((m - 1) % 3)).padStart(2, "0")}`;
};

/** A preset's days, as of `today`. */
export const resolvePreset = (preset: GoalPreset, today: string): GoalPeriod => {
  const month = today.slice(0, 7);
  const year = today.slice(0, 4);
  const nextYear = String(Number(year) + 1);
  switch (preset) {
    case "thisMonth":
      return { kind: "month", start: `${month}-01`, end: lastDayOf(month) };
    case "restOfMonth":
      return { kind: "rest", start: today, end: lastDayOf(month) };
    case "nextMonth": {
      const next = shiftMonthKey(month, 1);
      return { kind: "month", start: `${next}-01`, end: lastDayOf(next) };
    }
    case "thisQuarter": {
      const q = quarterStart(month);
      return { kind: "quarter", start: `${q}-01`, end: lastDayOf(shiftMonthKey(q, 2)) };
    }
    case "nextQuarter": {
      const q = shiftMonthKey(quarterStart(month), 3);
      return { kind: "quarter", start: `${q}-01`, end: lastDayOf(shiftMonthKey(q, 2)) };
    }
    case "thisYear":
      return { kind: "year", start: `${year}-01-01`, end: `${year}-12-31` };
    case "restOfYear":
      return { kind: "rest", start: today, end: `${year}-12-31` };
    case "nextYear":
      return { kind: "year", start: `${nextYear}-01-01`, end: `${nextYear}-12-31` };
  }
};

/** Goals start no earlier than the 1st of the current month (see earliestGoalStart). */
export const earliestGoalStart = (today: string): string => `${today.slice(0, 7)}-01`;

/**
 * The presets that can be picked today. "This quarter" and "this year" only while they
 * begin this month: an earlier start would reach into months whose days may not be split
 * by category (summaries from before Dec 2026), and a goal is about what's to come.
 * "Rest of this month" and "rest of this year" only when they'd differ from the whole.
 */
export const availablePresets = (today: string): GoalPreset[] => {
  const earliest = earliestGoalStart(today);
  const all: GoalPreset[] = [
    "thisMonth",
    "restOfMonth",
    "nextMonth",
    "thisQuarter",
    "nextQuarter",
    "thisYear",
    "restOfYear",
    "nextYear",
  ];
  const seen = new Set<string>();
  return all.filter((preset) => {
    const { start, end } = resolvePreset(preset, today);
    if (start < earliest) return false;
    const key = `${start}..${end}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

/** Whether a period's days fit its kind (a month is a whole calendar month, …). */
const periodShapeOk = ({ kind, start, end }: GoalPeriod): boolean => {
  if (kind === "rest" || kind === "custom") return true;
  const months = { month: 1, quarter: 3, year: 12 }[kind];
  const first = start.slice(0, 7);
  if (start !== `${first}-01` || end !== lastDayOf(shiftMonthKey(first, months - 1))) return false;
  if (kind === "quarter") return quarterStart(first) === first;
  if (kind === "year") return first.endsWith("-01");
  return true;
};

/** Relative targets need a whole period to compare with. */
export const canBeRelative = (period: Pick<GoalPeriod, "kind">): boolean =>
  period.kind === "month" || period.kind === "quarter" || period.kind === "year";

/**
 * The days a relative target compares with: the period just before (last month, last
 * quarter, last year), or the same period a year earlier. Null for periods that aren't
 * whole calendar periods.
 */
export const baselineRange = (
  period: GoalPeriod,
  baseline: GoalBaseline,
): { start: string; end: string } | null => {
  if (!canBeRelative(period)) return null;
  const months = { month: 1, quarter: 3, year: 12 }[period.kind as "month" | "quarter" | "year"];
  const shift = baseline === "lastYear" ? -12 : -months;
  const first = shiftMonthKey(period.start.slice(0, 7), shift);
  return { start: `${first}-01`, end: lastDayOf(shiftMonthKey(first, months - 1)) };
};

// ---- validation -------------------------------------------------------------------------

export type GoalError =
  | "ledger"
  | "currency"
  | "categories"
  | "keyword"
  | "period"
  | "start"
  | "length"
  | "amount"
  | "percent"
  | "relative";

/**
 * What's wrong with a goal's days, or null: well formed, the right shape for its kind, not
 * over, at most MAX_GOAL_DAYS long and not too far ahead. `isNew` also checks the start
 * (no earlier than this month: earlier months may be only partly in the period). A goal
 * circle's period follows the same rules (circlePlan.ts).
 */
export const goalPeriodError = (
  period: GoalPeriod,
  today: string,
  { isNew = true }: { isNew?: boolean } = {},
): Extract<GoalError, "period" | "start" | "length"> | null => {
  if (!period || typeof period !== "object") return "period";
  if (!isGoalDay(period.start) || !isGoalDay(period.end) || period.end < period.start)
    return "period";
  if (!periodShapeOk(period)) return "period";
  if (isNew && period.start < earliestGoalStart(today)) return "start";
  if (period.end < today) return "period";
  if (daysBetween(period.start, period.end) > MAX_GOAL_DAYS) return "length";
  if (daysBetween(today, period.end) > MAX_GOAL_HORIZON_DAYS) return "length";
  return null;
};

/**
 * What's wrong with a goal as the form would save it, or null. `today` is the person's
 * own day; `isNew` checks the start (an open goal being edited keeps the start it had).
 */
export const validateGoal = (
  goal: GoalInput,
  today: string,
  { isNew = true }: { isNew?: boolean } = {},
): GoalError | null => {
  if (typeof goal.ledgerId !== "string" || !goal.ledgerId) return "ledger";
  if (typeof goal.currency !== "string" || !/^[A-Z]{3}$/.test(goal.currency)) return "currency";
  const { scope, period, target } = goal;
  if (scope.kind === "categories") {
    const ids = scope.categoryIds;
    if (!ids.length || ids.length > MAX_GOAL_CATEGORIES || new Set(ids).size !== ids.length)
      return "categories";
  }
  if (scope.kind === "keyword") {
    const query = scope.query.trim();
    if (!query || query.length > MAX_GOAL_KEYWORD_LENGTH || !parseQuery(query)) return "keyword";
  }
  const periodError = goalPeriodError(period, today, { isNew });
  if (periodError) return periodError;
  if (target.kind === "amount") {
    if (!(target.amount > 0) || target.amount > MAX_GOAL_AMOUNT || !isFinite(target.amount))
      return "amount";
  } else {
    if (!canBeRelative(period)) return "relative";
    if (!(target.percent > 0) || target.percent > MAX_GOAL_PERCENT) return "percent";
  }
  return null;
};

// ---- spending ---------------------------------------------------------------------------

type ByCategoryLike = {
  [categoryId: string]: { [currency: string]: number | undefined } | undefined;
};

/** The parts of a month doc (LedgerMonth) a goal reads. */
export type GoalMonth = {
  byCategory?: ByCategoryLike;
  oneOffByCategory?: ByCategoryLike;
  byDayCategory?: { [day: string]: ByCategoryLike | undefined };
  sublogFixedByCategory?: ByCategoryLike;
};

/** Month docs by "YYYY-MM"; a missing month spent nothing. */
export type GoalMonths = Readonly<Record<string, GoalMonth | null | undefined>>;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Lines that never count toward a goal. */
const neverCounts = (line: string) =>
  line === ONE_OFF_LINE || line === PAYMENTS_CATEGORY || line === INCOME_CATEGORY;

/** Whether a line (a category id, or a sublog's fixed line) counts toward the scope. */
const countsLine = (scope: GoalScope, fixedIds: ReadonlySet<string>, line: string): boolean => {
  if (neverCounts(line)) return false;
  if (scope.kind === "keyword") return false; // counted from entries (keywordSpent)
  if (scope.kind === "categories") return scope.categoryIds.includes(line);
  if (scope.everydayOnly) return line !== SUBLOG_FIXED_LINE && !fixedIds.has(line);
  return true;
};

/** A whole month, from its per-category totals (one-offs out). */
const wholeMonthSpent = (
  doc: GoalMonth,
  scope: GoalScope,
  currency: string,
  fixedIds: ReadonlySet<string>,
): number => {
  const lines = everydayByCategory(doc);
  let sum = 0;
  for (const [id, amounts] of Object.entries(lines)) {
    if (!countsLine(scope, fixedIds, id)) continue;
    sum += amounts[currency] ?? 0;
  }
  // Sublogs' fixed parts sit inside their linked lines here, but on a line of their own in
  // the days: take them out wherever the days would leave them out.
  for (const [id, amounts] of Object.entries(doc.sublogFixedByCategory ?? {})) {
    if (!countsLine(scope, fixedIds, id)) continue;
    const fixedPart = amounts?.[currency] ?? 0;
    if (scope.kind === "categories" || (scope.kind === "total" && scope.everydayOnly))
      sum -= fixedPart;
  }
  return sum;
};

/** Some days of a month, from its days split by category. */
const daysSpent = (
  doc: GoalMonth,
  month: string,
  from: string,
  to: string,
  scope: GoalScope,
  currency: string,
  fixedIds: ReadonlySet<string>,
): number => {
  let sum = 0;
  for (const [dd, lines] of Object.entries(doc.byDayCategory ?? {})) {
    const day = `${month}-${dd}`;
    if (day < from || day > to) continue;
    for (const [line, amounts] of Object.entries(lines ?? {})) {
      if (countsLine(scope, fixedIds, line)) sum += amounts?.[currency] ?? 0;
    }
  }
  return sum;
};

/** An entry as a keyword goal reads it (LedgerEntry has all of this). */
export type GoalEntry = SearchableEntry & {
  categoryId: string;
  date: string;
  oneOff?: boolean;
  paidBy?: string;
  authorUid?: string;
  from?: string;
  to?: string;
  /** Split costs: counted by members' shares (spendingEffect). */
  split?: unknown;
};

/**
 * What matching entries came to between two days: spending net of refunds, without
 * one-offs, payments or income, as the month summaries count it for the other goals.
 */
export const keywordSpent = ({
  start,
  end,
  query,
  currency,
  entries,
  categoryName,
}: {
  start: string;
  end: string;
  query: string;
  currency: string;
  entries: ReadonlyArray<GoalEntry>;
  categoryName: (categoryId: string) => string;
}): number => {
  const parsed = parseQuery(query);
  if (!parsed) return 0;
  let sum = 0;
  for (const e of entries) {
    if (e.currency !== currency || e.date < start || e.date > end) continue;
    if (isOneOff(e) || isPayment(e) || isIncome(e)) continue;
    if (!(typeof e.amount === "number" && e.amount > 0)) continue;
    if (entryMatches(parsed, e, categoryName(e.categoryId))) sum += spendingEffect(e);
  }
  return round2(sum);
};

/** What a keyword goal reads besides month docs: the entries of the months it covers. */
export type GoalEntries = {
  entries: ReadonlyArray<GoalEntry>;
  categoryName: (categoryId: string) => string;
};

/**
 * What a log spent toward a goal's scope between two days (inclusive), in one currency.
 * Months wholly inside the range use their per-category totals; a month the range only
 * partly covers uses its days. A partly covered month without days split by category
 * (summarised before Dec 2026, which goals can't reach: earliestGoalStart) counts whole.
 */
export const spentBetween = ({
  start,
  end,
  scope,
  currency,
  byMonth,
  fixedIds = new Set(),
  keyword,
}: {
  start: string;
  end: string;
  scope: GoalScope;
  currency: string;
  byMonth: GoalMonths;
  /** The log's fixed categories (fixedCategoryIds in ledgerBudget.ts). */
  fixedIds?: ReadonlySet<string>;
  /** A keyword goal's entries; without them it has spent nothing. */
  keyword?: GoalEntries;
}): number => {
  if (scope.kind === "keyword") {
    return keyword ? keywordSpent({ start, end, query: scope.query, currency, ...keyword }) : 0;
  }
  let sum = 0;
  for (const month of monthsOf(start, end)) {
    const doc = byMonth[month];
    if (!doc) continue;
    const from = start > `${month}-01` ? start : `${month}-01`;
    const last = lastDayOf(month);
    const to = end < last ? end : last;
    const whole = from === `${month}-01` && to === last;
    sum +=
      whole || !doc.byDayCategory
        ? wholeMonthSpent(doc, scope, currency, fixedIds)
        : daysSpent(doc, month, from, to, scope, currency, fixedIds);
  }
  return round2(sum);
};

/**
 * The months a goal reads: its own, and its baseline's for a relative target. A keyword
 * goal reads these months' entries (by their `month`) instead of their summaries.
 */
export const goalMonths = (goal: Pick<GoalInput, "period" | "target">): string[] => {
  const months = new Set(monthsOf(goal.period.start, goal.period.end));
  if (goal.target.kind === "relative") {
    const range = baselineRange(goal.period, goal.target.baseline);
    if (range) for (const m of monthsOf(range.start, range.end)) months.add(m);
  }
  return [...months].sort();
};

/** What a relative target compares with, spent the same way the goal counts. */
export const baselineSpent = (
  goal: GoalInput,
  byMonth: GoalMonths,
  fixedIds?: ReadonlySet<string>,
  keyword?: GoalEntries,
): number | null => {
  if (goal.target.kind !== "relative") return null;
  const range = baselineRange(goal.period, goal.target.baseline);
  if (!range) return null;
  const { scope, currency } = goal;
  return spentBetween({ ...range, scope, currency, byMonth, fixedIds, keyword });
};

/**
 * The goal's limit: its amount, or its percentage of the baseline. Null for a relative
 * goal whose baseline spent nothing (there's nothing to take a percentage of).
 */
export const goalLimit = (goal: GoalInput, baseline: number | null): number | null => {
  if (goal.target.kind === "amount") return goal.target.amount;
  if (baseline === null || baseline <= 0) return null;
  return round2((baseline * goal.target.percent) / 100);
};

// ---- progress and results ---------------------------------------------------------------

export type GoalPhase = "upcoming" | "running" | "ended";

/** "ahead": spending faster than the days are going by. */
export type GoalState = "onTrack" | "ahead" | "over";

export type GoalProgress = {
  phase: GoalPhase;
  spent: number;
  limit: number | null;
  /** spent / limit (0 without a limit). */
  share: number;
  /** How much of the period has gone by, today included: 0 before, 1 after. */
  elapsedShare: number;
  /** Days still to go, today included; 0 once it's over. */
  daysLeft: number;
  state: GoalState;
};

export const goalPhase = (period: GoalPeriod, today: string): GoalPhase =>
  today < period.start ? "upcoming" : today > period.end ? "ended" : "running";

export const goalProgress = ({
  goal,
  byMonth,
  fixedIds,
  keyword,
  today,
}: {
  goal: GoalInput;
  byMonth: GoalMonths;
  fixedIds?: ReadonlySet<string>;
  keyword?: GoalEntries;
  today: string;
}): GoalProgress => {
  const { period, scope, currency } = goal;
  const phase = goalPhase(period, today);
  const spent =
    phase === "upcoming"
      ? 0
      : spentBetween({ ...period, scope, currency, byMonth, fixedIds, keyword });
  const limit = goalLimit(goal, baselineSpent(goal, byMonth, fixedIds, keyword));
  const total = daysBetween(period.start, period.end);
  const elapsedShare =
    phase === "upcoming" ? 0 : phase === "ended" ? 1 : daysBetween(period.start, today) / total;
  const daysLeft =
    phase === "upcoming" ? total : phase === "ended" ? 0 : daysBetween(today, period.end);
  const share = limit ? spent / limit : 0;
  const state: GoalState =
    limit !== null && spent > limit
      ? "over"
      : phase === "running" && limit !== null && share > elapsedShare
        ? "ahead"
        : "onTrack";
  return { phase, spent, limit, share, elapsedShare, daysLeft, state };
};

/**
 * How a goal came out once its period is over. `void` when its log is gone or no longer
 * the person's, or when a relative goal's baseline spent nothing.
 */
export const goalOutcome = ({
  goal,
  byMonth,
  fixedIds,
  keyword,
  logAvailable,
}: {
  goal: GoalInput;
  byMonth: GoalMonths;
  fixedIds?: ReadonlySet<string>;
  keyword?: GoalEntries;
  logAvailable: boolean;
}): GoalOutcome => {
  if (!logAvailable) return { status: "void", spent: 0, limit: 0, voidReason: "log" };
  const { period, scope, currency } = goal;
  const spent = spentBetween({ ...period, scope, currency, byMonth, fixedIds, keyword });
  const limit = goalLimit(goal, baselineSpent(goal, byMonth, fixedIds, keyword));
  if (limit === null) return { status: "void", spent, limit: 0, voidReason: "baseline" };
  return { status: spent <= limit ? "met" : "missed", spent, limit };
};

// ---- closing ----------------------------------------------------------------------------

/**
 * What a goal counts, in words, for its goal_ended notification: "Eating out + Coffee",
 * "everyday spending", "“coffee”". A category that's gone keeps its id.
 */
export const goalWhat = (
  scope: GoalScope,
  categories: ReadonlyArray<{ id: string; name?: unknown }>,
): string => {
  if (scope.kind === "total") return scope.everydayOnly ? "everyday spending" : "all spending";
  if (scope.kind === "keyword") return `“${scope.query.trim()}”`;
  const names = new Map(
    categories.map((c) => [c.id, typeof c.name === "string" && c.name ? c.name : c.id]),
  );
  return scope.categoryIds.map((id) => names.get(id) ?? id).join(" + ");
};

/** goal_ended's id: one per goal, so a run that repeats can't notify twice. */
export const goalEndedId = (goalId: string): string => `goal_ended_${goalId}`;
