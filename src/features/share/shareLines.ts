import dayjs from "@/utils/configuredDayjs";
import { Currency } from "@/types/user";
import { CurrencyAmounts, LedgerCategory, LedgerEntry, LedgerRollup } from "@/types/ledger";
import { resolveCategory, shiftMonth } from "@/utils/ledger";
import {
  aggregateMonth,
  isIncome,
  isOneOff,
  isPayment,
  spendingOf,
} from "../../../functions/src/ledgerAggregate";
import { isFixedCategory } from "@/utils/ledgerCategories";
import {
  budgetSummary,
  categoryShares,
  currenciesByUse,
  spentThroughDay,
} from "@/utils/ledgerStats";
import { BUDDY_WAKE_AT, confirmedNoSpendStreak } from "@/features/ledger/buddy/buddyMood";
import { KNICK_KNACK_IDS, KnickKnackId } from "@/features/ledger/buddy/knickknacks/catalog";
import type { KnickKnackFind } from "@/features/ledger/buddy/knickknacks/useUnseenFinds";

// Every entry a card reads is the sharer's own (they logged it). Split costs (Dec 2026):
// what counts is their share of each, whoever paid; nobody else's share of it.

/** What an entry I logged did to my spending: my share of it (spendingOf). */
const ownSpend = (e: Pick<LedgerEntry, "authorUid"> & Parameters<typeof spendingOf>[0]) =>
  spendingOf(e, e.authorUid);

/** My entries summarised as a month doc would be, counting only my shares of them. */
const ownAggregate = (entries: ReadonlyArray<LedgerEntry>) =>
  aggregateMonth(entries, { members: new Set(entries.map((e) => e.authorUid)) });

/**
 * The card's currency: the one I spend in most here, else the one my sublog spending is
 * in, else the log's default. A cost with no share of mine picks no currency (as the year
 * review's mainCurrencyOf).
 */
export const shareCurrency = (
  mine: ReadonlyArray<LedgerEntry>,
  fallback: Currency,
  myRollups: ReadonlyArray<Pick<LedgerRollup, "byMember">> = [],
  myUid = "",
): Currency =>
  currenciesByUse(mine.filter((e) => ownSpend(e) !== 0))[0] ??
  myRollups
    .flatMap((r) =>
      Object.entries(r.byMember?.[myUid] ?? {}).flatMap(([c, n]) => ((n ?? 0) > 0 ? [c] : [])),
    )
    .map((c) => c as Currency)[0] ??
  fallback;

/**
 * What a share card says. Brags only, and never an amount: ratios, percentages and counts.
 * Everything here is about the sharer's own entries in one financial log, so it says "I".
 */

export type ShareLineKind = "usual_day" | "no_spend" | "month_pace" | "budget" | "kept_up";

export type ShareLine = { kind: ShareLineKind; text: string };

/** How many lines a card holds. */
export const MAX_SHARE_LINES = 3;

/** Same weekday, this many weeks back, makes "a usual Saturday". */
export const USUAL_DAY_WEEKS = 8;
/** Fewer usable weeks than this and there's no "usual" to speak of. */
export const USUAL_DAY_MIN_WEEKS = 4;

/** Months of entries the cards read: this one and the two before (covers 8 weeks back). */
export const SHARE_MONTHS = 3;

export type ShareDayWord = "today" | "yesterday";

/**
 * Which day the daily card covers. A day out doesn't end at midnight: until the buddy
 * wakes (BUDDY_WAKE_AT, 07:00 local) the card is still about the evening before.
 */
export const shareDayOf = (today: string, localHour: number): { day: string; word: ShareDayWord } =>
  localHour < BUDDY_WAKE_AT
    ? { day: dayjs(today).subtract(1, "day").format("YYYY-MM-DD"), word: "yesterday" }
    : { day: today, word: "today" };

/** Month keys to load for `today`, oldest first. */
export const shareMonths = (today: string): string[] => {
  const month = today.slice(0, 7);
  return Array.from({ length: SHARE_MONTHS }, (_, i) => shiftMonth(month, i - SHARE_MONTHS + 1));
};

/**
 * An entry a card reads. Entries from a sublog are filed under the parent's linked line,
 * so they carry whether they were a fixed cost in the sublog itself (the linked line is
 * never fixed).
 */
export type ShareEntry = LedgerEntry & { fixed?: boolean };

const isFixedEntry = (e: ShareEntry, categories: ReadonlyArray<LedgerCategory>) =>
  e.fixed ?? isFixedCategory(resolveCategory(e.categoryId, categories));

/**
 * Spending a habit brag can be about: not a fixed cost (rent, bills; a sublog's too) nor
 * a one-off, which are paid in lumps or once, as the buddy leaves them out of its days
 * (withoutFixedCosts). A rent day eight weeks ago would make a usual Saturday look big.
 */
const isEverydayEntry = (e: ShareEntry, categories: ReadonlyArray<LedgerCategory>) =>
  !isFixedEntry(e, categories) && !isOneOff(e);

const dailyTotals = (entries: ReadonlyArray<LedgerEntry>, currency: Currency) => {
  const byDate = new Map<string, number>();
  for (const e of entries) {
    if (e.currency !== currency) continue;
    // Net spending, as the month counts it: refunds come off, income doesn't count.
    byDate.set(e.date, (byDate.get(e.date) ?? 0) + ownSpend(e));
  }
  return byDate;
};

/** Round down to a step, so a brag never overstates. */
const floorTo = (value: number, step: number) => Math.floor(value / step + 1e-9) * step;

/** "3×", "2.5×": whole steps from 3 up, half steps below. */
export const formatTimes = (ratio: number): string => {
  const n = ratio >= 3 ? floorTo(ratio, 1) : floorTo(ratio, 0.5);
  return `${Number.isInteger(n) ? n : n.toFixed(1)}×`;
};

/**
 * Today against the same weekday over the last USUAL_DAY_WEEKS weeks. Only weeks since the
 * first entry count (before that there was no logging to compare with). `byDate` is
 * everyday spending only (isEverydayEntry: see shareLines). Spending more than
 * usual says nothing; spending nothing only counts on a confirmed no-spend day, because an
 * unlogged day might just be a forgotten one.
 */
export const usualDayLine = ({
  byDate,
  firstDate,
  today,
  confirmedToday,
}: {
  byDate: ReadonlyMap<string, number>;
  firstDate: string | null;
  today: string;
  confirmedToday: boolean;
}): ShareLine | null => {
  if (!firstDate) return null;
  const base = dayjs(today);
  const weekday = base.format("dddd");
  const past = Array.from({ length: USUAL_DAY_WEEKS }, (_, i) =>
    base.subtract(7 * (i + 1), "day").format("YYYY-MM-DD"),
  ).filter((d) => d >= firstDate);
  if (past.length < USUAL_DAY_MIN_WEEKS) return null;
  const usual = past.reduce((sum, d) => sum + (byDate.get(d) ?? 0), 0) / past.length;
  if (usual <= 0) return null;

  const spent = byDate.get(today) ?? 0;
  if (spent <= 0) {
    return confirmedToday
      ? { kind: "usual_day", text: `Spent nothing on a ${weekday}, when I usually do!` }
      : null;
  }
  const ratio = usual / spent;
  if (ratio >= 1.5) {
    return {
      kind: "usual_day",
      text: `I spent ${formatTimes(ratio)} less than on a usual ${weekday}!`,
    };
  }
  const percentLess = floorTo((1 - spent / usual) * 100, 5);
  return percentLess >= 15
    ? { kind: "usual_day", text: `I spent ${percentLess}% less than on a usual ${weekday}!` }
    : null;
};

export const noSpendLine = (
  days: ReadonlySet<string>,
  today: string,
  dayWord: ShareDayWord = "today",
): ShareLine | null => {
  if (!days.has(today)) return null;
  const streak = confirmedNoSpendStreak(days, today);
  return streak >= 2
    ? { kind: "no_spend", text: `${streak} no-spend days in a row!` }
    : { kind: "no_spend", text: `Nothing spent ${dayWord} ✓` };
};

/**
 * This month so far against the same point last month. Needs logging from the start of
 * last month (a late start would make last month look small), and a real drop. `entries`
 * are everyday spending only (isEverydayEntry: see shareLines).
 */
export const monthPaceLine = ({
  entries,
  firstDate,
  today,
  currency,
}: {
  entries: ReadonlyArray<LedgerEntry>;
  firstDate: string | null;
  today: string;
  currency: Currency;
}): ShareLine | null => {
  const month = today.slice(0, 7);
  const lastMonth = shiftMonth(month, -1);
  if (!firstDate || firstDate > `${lastMonth}-03`) return null;
  const day = Number(today.slice(8, 10));
  const lastDays = dayjs(`${lastMonth}-01`).daysInMonth();
  const current = spentThroughDay(
    ownAggregate(entries.filter((e) => e.month === month)).byDay,
    currency,
    day,
  );
  const previous = spentThroughDay(
    ownAggregate(entries.filter((e) => e.month === lastMonth)).byDay,
    currency,
    Math.min(day, lastDays),
  );
  if (previous <= 0) return null;
  const percentLess = floorTo((1 - current / previous) * 100, 5);
  return percentLess >= 10
    ? { kind: "month_pace", text: `${percentLess}% less than this point last month` }
    : null;
};

/**
 * On track to stay under the month's budget. Budgets are for the whole log, so this is
 * only said when the sharer is its only member (their entries are all of it).
 */
/**
 * One month of entries summarised as the log's months/ doc would be: a sublog's fixed
 * costs (its entries marked `fixed`, one-offs aside) kept apart, as its roll-up does.
 */
const monthOf = (entries: ReadonlyArray<ShareEntry>, month: string) => {
  const inMonth = entries.filter((e) => e.month === month);
  const sublogFixedByCategory: Record<string, CurrencyAmounts> = {};
  for (const e of inMonth) {
    if (e.fixed !== true || isOneOff(e)) continue;
    const n = ownSpend(e);
    if (n === 0) continue;
    const line = (sublogFixedByCategory[e.categoryId] ??= {} as CurrencyAmounts);
    line[e.currency] = Math.round(((line[e.currency] ?? 0) + n) * 100) / 100;
  }
  const agg = ownAggregate(inMonth);
  return Object.keys(sublogFixedByCategory).length ? { ...agg, sublogFixedByCategory } : agg;
};

export const budgetLine = ({
  entries,
  today,
  currency,
  categories,
  totals,
  isSoleMember,
}: {
  entries: ReadonlyArray<ShareEntry>;
  today: string;
  currency: Currency;
  categories: ReadonlyArray<LedgerCategory>;
  /** The log's monthly totals (Ledger.monthlyBudget). */
  totals?: CurrencyAmounts;
  isSoleMember: boolean;
}): ShareLine | null => {
  if (!isSoleMember) return null;
  const month = today.slice(0, 7);
  const summary = budgetSummary({
    month,
    today,
    currency,
    agg: monthOf(entries, month),
    categories,
    totals,
    // Unbudgeted fixed costs are set aside at last month's, as on the log's own meter.
    previous: monthOf(entries, shiftMonth(month, -1)),
  });
  if (!summary || summary.over || summary.projected === null) return null;
  return summary.projected <= summary.budget
    ? { kind: "budget", text: "On track to stay under budget this month" }
    : null;
};

/**
 * The daily summary's lines, best first, at most MAX_SHARE_LINES. When nothing else
 * qualifies but the person logged or confirmed today, a modest "kept my log up" line;
 * otherwise none (the card has nothing honest to say yet).
 */
export const shareLines = ({
  entries,
  myUid,
  today,
  currency,
  categories,
  totals,
  noSpendDays,
  isSoleMember,
  dayWord = "today",
}: {
  entries: ReadonlyArray<ShareEntry>;
  myUid: string;
  /** The day the card covers (shareDayOf). */
  today: string;
  currency: Currency;
  categories: ReadonlyArray<LedgerCategory>;
  totals?: CurrencyAmounts;
  noSpendDays: ReadonlySet<string>;
  isSoleMember: boolean;
  /** How the lines name that day. */
  dayWord?: ShareDayWord;
}): ShareLine[] => {
  const mine = entries.filter((e) => e.authorUid === myUid && e.date <= today);
  // Entries someone else paid still count as days logged (firstDate, loggedToday): logging
  // them is activity. Only my share of each is my spending (ownSpend).
  const firstDate = mine.reduce<string | null>(
    (first, e) => (first === null || e.date < first ? e.date : first),
    null,
  );
  const confirmedToday = noSpendDays.has(today);
  // Habit brags compare everyday spending only; the budget line goes by the whole budget.
  const everyday = mine.filter((e) => isEverydayEntry(e, categories));
  const lines = [
    usualDayLine({ byDate: dailyTotals(everyday, currency), firstDate, today, confirmedToday }),
    noSpendLine(noSpendDays, today, dayWord),
    monthPaceLine({ entries: everyday, firstDate, today, currency }),
    budgetLine({ entries: mine, today, currency, categories, totals, isSoleMember }),
  ].filter((l): l is ShareLine => l !== null);
  if (lines.length) return lines.slice(0, MAX_SHARE_LINES);
  const loggedToday = mine.some((e) => e.date === today);
  return loggedToday || confirmedToday
    ? [{ kind: "kept_up", text: `Kept my log up ${dayWord}` }]
    : [];
};

/**
 * My entries in one sublog, as the parent counts them: from the link's first month on,
 * its spending only (income and loans & paybacks stay the sublog's, as in rollupFor),
 * under the parent's linked category, each marked fixed or not by the sublog's own
 * categories. Ids are prefixed so they can't clash with the parent's.
 */
export const sublogShareEntries = ({
  entries,
  myUid,
  categoryId,
  since,
  sublogCategories,
}: {
  entries: ReadonlyArray<LedgerEntry>;
  myUid: string;
  /** The parent's line for this sublog. */
  categoryId: string;
  /** "YYYY-MM": the first month that rolls up. */
  since: string;
  sublogCategories: ReadonlyArray<LedgerCategory>;
}): ShareEntry[] =>
  entries
    .filter((e) => e.authorUid === myUid && e.month >= since && !isIncome(e) && !isPayment(e))
    .map((e) => ({
      ...e,
      id: `${categoryId}:${e.id}`,
      categoryId,
      fixed: isFixedCategory(resolveCategory(e.categoryId, sublogCategories)),
    }));

/** A pie slice: its share, and the amount behind it (shown only when the sharer opts in). */
export type BreakdownSlice = { id: string; name: string; share: number; amount: number };

/** Most slices a breakdown shows before the rest become "other". */
export const MAX_BREAKDOWN_SLICES = 8;

/** A breakdown covers one day ("YYYY-MM-DD") or one month ("YYYY-MM"). */
export type BreakdownPeriod = { day: string } | { month: string };

/**
 * My spending in one day or month by category, as shares only (biggest first), with
 * anything past MAX_BREAKDOWN_SLICES folded into "other". A day leaves out fixed costs
 * (rent on the 1st would swallow the pie), a sublog's included; a month keeps them.
 * A month also takes in my part of its sublog roll-ups, under their linked lines.
 */
export const breakdownSlices = ({
  entries,
  myUid,
  period,
  currency,
  categories,
  rollups = [],
}: {
  entries: ReadonlyArray<ShareEntry>;
  myUid: string;
  period: BreakdownPeriod;
  currency: Currency;
  categories: ReadonlyArray<LedgerCategory>;
  /** The month's roll-ups (month cards only; a day uses sublog entries instead). */
  rollups?: ReadonlyArray<Pick<LedgerRollup, "month" | "categoryId" | "byMember">>;
}): BreakdownSlice[] => {
  const mine = entries.filter(
    (e) =>
      e.authorUid === myUid &&
      ("day" in period
        ? e.date === period.day && !isFixedEntry(e, categories)
        : e.month === period.month),
  );
  const agg = ownAggregate(mine);
  if ("month" in period) {
    for (const r of rollups) {
      const amount = r.month === period.month ? (r.byMember?.[myUid]?.[currency] ?? 0) : 0;
      if (amount <= 0) continue;
      const line = (agg.byCategory[r.categoryId] ??= {});
      line[currency] = Math.round(((line[currency] ?? 0) + amount) * 100) / 100;
    }
  }
  const shares = categoryShares(agg, currency, categories);
  const shown = shares.length > MAX_BREAKDOWN_SLICES + 1 ? MAX_BREAKDOWN_SLICES : shares.length;
  const slices = shares
    .slice(0, shown)
    .map(({ id, name, share, amount }) => ({ id, name, share, amount }));
  const folded = shares.slice(shown);
  const rest = folded.reduce((sum, s) => sum + s.share, 0);
  const restAmount = folded.reduce((sum, s) => sum + s.amount, 0);
  return rest > 0
    ? [...slices, { id: "other", name: "other", share: rest, amount: restAmount }]
    : slices;
};

/** What a pie's key shows beside each name: its share in percent, or the amount behind it. */
export type PieFigures = "percent" | "amounts";

/**
 * Whole percentages for shares (fractions of 1), rounded so they add up to 100 (the
 * biggest remainders round up). A slice too small to reach 1% says "<1%", never "0%".
 */
export const percentLabels = (shares: ReadonlyArray<number>): string[] => {
  const total = shares.reduce((sum, s) => sum + s, 0);
  if (total <= 0) return shares.map(() => "");
  const exact = shares.map((s) => (s / total) * 100);
  const whole = exact.map(Math.floor);
  const short = 100 - whole.reduce((sum, w) => sum + w, 0);
  exact
    .map((x, i) => ({ i, rest: x - whole[i] }))
    .sort((a, b) => b.rest - a.rest)
    .slice(0, short)
    .forEach(({ i }) => whole[i]++);
  return whole.map((w, i) => (w === 0 && shares[i] > 0 ? "<1%" : `${w}%`));
};

/**
 * One of the knick-knacks the person has kept (seen), each item equally likely however
 * many copies they hold; null with none. Counts never reach the card.
 */
export const pickShareKnickKnack = (
  finds: ReadonlyArray<Pick<KnickKnackFind, "item" | "seenAt">>,
  rand: () => number = Math.random,
): KnickKnackId | null => {
  const kept = new Set(finds.filter((f) => f.seenAt).map((f) => f.item));
  const items = KNICK_KNACK_IDS.filter((id) => kept.has(id));
  return items.length ? items[Math.min(items.length - 1, Math.floor(rand() * items.length))] : null;
};
