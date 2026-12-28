import dayjs from "@/utils/configuredDayjs";
import type { Goal, GoalInput, GoalPeriod, GoalScope } from "@/types/goal";
import type { LedgerCategory } from "@/types/ledger";
import { resolveCategory } from "@/utils/ledger";
import { formatAmount } from "@/utils/ledgerEntries";
import { formatShortDate } from "@/utils/dateFormat";
import type { DisplayPrefs } from "@/utils/displayPrefs";
import {
  baselineRange,
  canBeRelative,
  daysBetween,
  daysInMonthKey,
  GoalPreset,
  GoalProgress,
  resolvePreset,
  shiftMonthKey,
} from "../../functions/src/goalPlan";

/**
 * Words for goals (functions/src/goalPlan.ts has the rules): their one-line sentence,
 * periods, and how a goal is going. Pure, so the page and its tests share them.
 */

const day = (d: string) => dayjs(d);

/** "december", "december 2027" outside `thisYear`. */
const monthName = (month: string, thisYear: string) => {
  const d = day(`${month}-01`);
  const name = d.format("MMMM").toLowerCase();
  return month.slice(0, 4) === thisYear ? name : `${name} ${month.slice(0, 4)}`;
};

/**
 * A period as a short phrase: "december", "jan–mar 2027", "2027", "28–31 dec",
 * "28 dec – 28 feb". The year only when it isn't this one.
 */
export const periodLabel = (period: GoalPeriod, today: string, prefs?: DisplayPrefs): string => {
  const thisYear = today.slice(0, 4);
  const { kind, start, end } = period;
  if (kind === "month") return monthName(start.slice(0, 7), thisYear);
  if (kind === "year") return start.slice(0, 4);
  if (kind === "quarter") {
    const a = day(start).format("MMM").toLowerCase();
    const b = day(end).format("MMM").toLowerCase();
    return start.slice(0, 4) === thisYear ? `${a}–${b}` : `${a}–${b} ${start.slice(0, 4)}`;
  }
  const from = formatShortDate(day(start), prefs).toLowerCase();
  const to = formatShortDate(day(end), prefs).toLowerCase();
  const range = start === end ? from : `${from} – ${to}`;
  return end.slice(0, 4) === thisYear ? range : `${range} ${end.slice(0, 4)}`;
};

/** What the wizard's "when" step calls each preset. */
export const PRESET_NAMES: Record<GoalPreset, string> = {
  thisMonth: "this month",
  restOfMonth: "rest of this month",
  nextMonth: "next month",
  thisQuarter: "this quarter",
  nextQuarter: "next quarter",
  thisYear: "this year",
  restOfYear: "rest of this year",
  nextYear: "next year",
};

/** The preset a saved period came from, if it still matches one today. */
export const presetOf = (period: GoalPeriod, today: string): GoalPreset | null => {
  const presets = Object.keys(PRESET_NAMES) as GoalPreset[];
  return (
    presets.find((p) => {
      const r = resolvePreset(p, today);
      return r.kind === period.kind && r.start === period.start && r.end === period.end;
    }) ?? null
  );
};

/** What a goal counts, in words: "Eating out + Coffee", "everyday spending", "“coffee”". */
export const scopeLabel = (scope: GoalScope, categories: ReadonlyArray<LedgerCategory>): string => {
  if (scope.kind === "total") return scope.everydayOnly ? "everyday spending" : "all spending";
  if (scope.kind === "keyword") return `“${scope.query.trim()}”`;
  return scope.categoryIds.map((id) => resolveCategory(id, categories).name).join(" + ");
};

/** The baseline a relative target compares with: "december", "jan–mar 2026". */
export const baselineLabel = (goal: Pick<GoalInput, "period" | "target">, today: string) => {
  if (goal.target.kind !== "relative") return null;
  const range = baselineRange(goal.period, goal.target.baseline);
  return range ? periodLabel({ kind: goal.period.kind, ...range }, today) : null;
};

/**
 * A goal in one line: "Eating out under 30,000 JPY", "everyday spending under 80% of
 * december", "“coffee”: under 5,000 JPY".
 */
export const goalSentence = (
  goal: Pick<GoalInput, "scope" | "target" | "currency" | "period">,
  categories: ReadonlyArray<LedgerCategory>,
  today: string,
): string => {
  const what = scopeLabel(goal.scope, categories);
  const limit =
    goal.target.kind === "amount"
      ? formatAmount(goal.target.amount, goal.currency)
      : `${goal.target.percent}% of ${baselineLabel(goal, today) ?? "before"}`;
  return `${what} under ${limit}`;
};

/** How a running or upcoming goal is going, in a few words: "on track · 4 days left". */
export const progressDetail = (
  progress: GoalProgress,
  period: GoalPeriod,
  currency: string,
  prefs?: DisplayPrefs,
): string => {
  if (progress.phase === "upcoming") {
    return `starts ${formatShortDate(day(period.start), prefs).toLowerCase()}`;
  }
  const left =
    progress.phase === "ended"
      ? "ended · late entries still count today"
      : progress.daysLeft === 1
        ? "last day"
        : `${progress.daysLeft} days left`;
  if (progress.limit === null) return `nothing to compare with yet · ${left}`;
  if (progress.state === "over") {
    return `${formatAmount(round2(progress.spent - progress.limit), currency)} over · ${left}`;
  }
  return `${progress.state === "ahead" ? "ahead of pace" : "on track"} · ${left}`;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Open goals ending soonest first; past ones (with a result) newest first. */
export const arrangeGoals = (goals: ReadonlyArray<Goal>) => {
  const open = goals
    .filter((g) => !g.result)
    .sort((a, b) => a.period.end.localeCompare(b.period.end) || a.id.localeCompare(b.id));
  const past = goals
    .filter((g) => !!g.result)
    .sort((a, b) => b.period.end.localeCompare(a.period.end) || a.id.localeCompare(b.id));
  return { open, past };
};

/** "✓ met" / "missed" / "ended with its log", for past goals. */
export const OUTCOME_WORDS = {
  met: "✓ met",
  missed: "missed",
  void: "ended with its log",
} as const;

/** A past goal's outcome in words: a void one says why. */
export const outcomeWords = (result: { status: keyof typeof OUTCOME_WORDS; voidReason?: string }) =>
  result.status === "void" && result.voidReason === "baseline"
    ? "nothing to compare with"
    : OUTCOME_WORDS[result.status];

/**
 * A span of days the limit step shows for reference: what the goal's scope came to then.
 * "previous" and "lastYear" are a percentage's baselines; "lastMonth" stands in for
 * periods that can't take a percentage (the rest of a month or year, your own dates).
 */
export type LimitReference = {
  key: "previous" | "lastYear" | "lastMonth";
  start: string;
  end: string;
};

/**
 * What the limit step compares with, whichever kind of limit is picked: for a whole
 * month, quarter or year, the one before and (but for years) the same one a year before,
 * as a percentage would; otherwise the last whole month before today's.
 */
export const limitReferences = (period: GoalPeriod, today: string): LimitReference[] => {
  if (canBeRelative(period)) {
    const keys =
      period.kind === "year" ? (["previous"] as const) : (["previous", "lastYear"] as const);
    return keys.flatMap((key) => {
      const range = baselineRange(period, key);
      return range ? [{ key, ...range }] : [];
    });
  }
  const month = shiftMonthKey(today.slice(0, 7), -1);
  const last = `${month}-${String(daysInMonthKey(month)).padStart(2, "0")}`;
  return [{ key: "lastMonth", start: `${month}-01`, end: last }];
};

/** What `spent` over `ref` comes to over the goal's own days, at the same daily pace. */
export const atThatPace = (
  spent: number,
  ref: Pick<LimitReference, "start" | "end">,
  period: Pick<GoalPeriod, "start" | "end">,
): number =>
  Math.round(
    ((spent * daysBetween(period.start, period.end)) / daysBetween(ref.start, ref.end)) * 100,
  ) / 100;

/** "YYYY-MM-DD", the last day of a "YYYY-MM" month. */
const monthEnd = (month: string) => `${month}-${String(daysInMonthKey(month)).padStart(2, "0")}`;

/**
 * The part of a reference span there's a full record of: from the log's first month with
 * any data (`firstMonth`) to the last month that's over before today's, as whole months.
 * Null when no whole month of it qualifies.
 */
export const completeSpan = (
  ref: Pick<LimitReference, "start" | "end">,
  firstMonth: string | null,
  today: string,
): { start: string; end: string } | null => {
  if (!firstMonth) return null;
  const from = firstMonth > ref.start.slice(0, 7) ? firstMonth : ref.start.slice(0, 7);
  const lastOver = shiftMonthKey(today.slice(0, 7), -1);
  const to = lastOver < ref.end.slice(0, 7) ? lastOver : ref.end.slice(0, 7);
  return from > to ? null : { start: `${from}-01`, end: monthEnd(to) };
};

/**
 * Whether the log's record starts partway through a reference span, so what it came to
 * is only part of the story: a percentage of it would be far too low a limit.
 */
export const isPartlyCovered = (
  ref: Pick<LimitReference, "start" | "end">,
  firstMonth: string | null,
): boolean =>
  !!firstMonth && firstMonth > ref.start.slice(0, 7) && firstMonth <= ref.end.slice(0, 7);

/** A figure rounded to three significant digits: 541,234 → 541,000; 5,467 → 5,470. */
export const roundFigure = (n: number): number => {
  if (!(n > 0)) return 0;
  const step = 10 ** Math.max(-2, Math.floor(Math.log10(n)) - 2);
  return Math.round(Math.round(n / step) * step * 100) / 100;
};

/** The limits the step suggests from a pace: the same pace, then 10% and 20% less. */
export const suggestedLimits = (base: number): { label: string; amount: number }[] =>
  base > 0
    ? [
        { label: "same pace", amount: roundFigure(base) },
        { label: "10% less", amount: roundFigure(base * 0.9) },
        { label: "20% less", amount: roundFigure(base * 0.8) },
      ]
    : [];
