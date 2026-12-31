import dayjs from "@/utils/configuredDayjs";
import { Currency } from "@/types/user";
import { CurrencyAmounts, LedgerCategory, LedgerEntry, LedgerMonth } from "@/types/ledger";
import { currenciesByCount } from "@/utils/currency";
import { formatMonth, resolveCategory, shiftMonth } from "@/utils/ledger";
import { formatDate } from "@/utils/dateFormat";
// Single source of truth for monthly aggregation, shared with the Cloud Function.
import {
  aggregateMonth,
  everydayByCategory,
  MonthAggregate,
} from "../../functions/src/ledgerAggregate";
import type { SplitLog } from "../../functions/src/splitPlan";
import {
  budgetLines,
  budgetPace,
  fixedCategoryIds,
  isFixedCategory,
  totalIn,
} from "../../functions/src/ledgerBudget";

export { needsLastMonth } from "../../functions/src/ledgerBudget";

export type { MonthAggregate };

/**
 * Aggregate loaded entries exactly the way the backend builds month documents. With the
 * log's split settings (splitLogOf), an entry not stamped yet counts by the default split,
 * as the server will count it.
 */
export const aggregateEntries = (
  entries: ReadonlyArray<LedgerEntry>,
  log?: SplitLog | null,
): MonthAggregate => aggregateMonth(entries, { log });

/** Currencies by number of entries (most first), ties in the standard picker order. */
export const currenciesByUse = (
  entries: ReadonlyArray<Pick<LedgerEntry, "currency">>,
): Currency[] => {
  const counts = new Map<Currency, number>();
  for (const { currency } of entries) counts.set(currency, (counts.get(currency) ?? 0) + 1);
  return currenciesByCount(counts);
};

export type Share = { id: string; name: string; amount: number; share: number };

const toShares = (
  buckets: Record<string, CurrencyAmounts>,
  currency: Currency,
  nameOf: (id: string) => string,
): Share[] => {
  const rows = Object.entries(buckets)
    .map(([id, amounts]) => ({ id, name: nameOf(id), amount: amounts[currency] ?? 0 }))
    .filter((r) => r.amount > 0);
  const total = rows.reduce((sum, r) => sum + r.amount, 0);
  return rows
    .map((r) => ({ ...r, share: total > 0 ? r.amount / total : 0 }))
    .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
};

export const categoryShares = (
  agg: Pick<MonthAggregate, "byCategory">,
  currency: Currency,
  categories: ReadonlyArray<LedgerCategory>,
): Share[] => toShares(agg.byCategory, currency, (id) => resolveCategory(id, categories).name);

/**
 * Rows in the order set in the Categories panel (stable; unknown ids last). Shares are
 * computed largest-first, so use this for display only — not when the biggest matters.
 */
export const inCategoryOrder = <T extends { id: string }>(
  rows: ReadonlyArray<T>,
  categories: ReadonlyArray<LedgerCategory>,
): T[] =>
  [...rows].sort((a, b) => {
    const diff = resolveCategory(a.id, categories).order - resolveCategory(b.id, categories).order;
    return diff || 0; // Infinity - Infinity is NaN: two unknown ids keep their order
  });

/** How many top categories the stacked category bar draws individually. */
export const BAR_SEGMENTS = 4;

/** A category's fill in the stacked bar: its index among the drawn ones, or "rest". */
export type BarSegment = number | "rest";

/**
 * The stacked category bar: the largest `BAR_SEGMENTS` categories, shown in
 * Categories-panel order, then everything else grouped as "rest". `segmentOf` gives
 * each category id its fill, so other views (the share rows) can show the same key.
 */
export const categoryBarSegments = (
  shares: ReadonlyArray<Share>,
  categories: ReadonlyArray<LedgerCategory>,
) => {
  const top = inCategoryOrder(shares.slice(0, BAR_SEGMENTS), categories);
  const restShares = shares.slice(BAR_SEGMENTS);
  const rest = restShares.reduce((sum, s) => sum + s.share, 0);
  const segmentOf = new Map<string, BarSegment>();
  top.forEach((s, i) => segmentOf.set(s.id, i));
  restShares.forEach((s) => segmentOf.set(s.id, "rest"));
  return { top, rest, segmentOf };
};

export const memberShares = (
  agg: Pick<MonthAggregate, "byMember">,
  currency: Currency,
  names: Record<string, string>,
): Share[] => toShares(agg.byMember, currency, (uid) => names[uid] ?? "Former member");

/** Days of `month` that have happened as of `today` (all of them for past months). */
export const elapsedDays = (month: string, today: string): number => {
  const days = dayjs(`${month}-01`).daysInMonth();
  const todayMonth = today.slice(0, 7);
  if (month < todayMonth) return days;
  if (month > todayMonth) return 0;
  return Number(today.slice(8, 10));
};

export type StatPoint = {
  key: string;
  date: dayjs.Dayjs;
  label: string;
  amount: number;
  cumulative: number;
  count?: number;
};

/** Zero-filled daily series for the month (up to today for the current month). */
export const dailySeries = (
  month: string,
  byDay: MonthAggregate["byDay"],
  currency: Currency,
  today: string,
): StatPoint[] => {
  const shown = Math.max(1, elapsedDays(month, today) || dayjs(`${month}-01`).daysInMonth());
  let cumulative = 0;
  return Array.from({ length: shown }, (_, i) => {
    const dd = String(i + 1).padStart(2, "0");
    const date = dayjs(`${month}-${dd}`);
    const amount = byDay[dd]?.[currency] ?? 0;
    cumulative = Math.round((cumulative + amount) * 100) / 100;
    return {
      key: `${month}-${dd}`,
      date,
      label: formatDate(date, { year: false }),
      amount,
      cumulative,
    };
  });
};

/** One point per month (oldest first) from month totals; missing months are zero. */
export const monthlySeries = (
  months: ReadonlyArray<string>,
  totalsByMonth: Record<string, CurrencyAmounts | undefined>,
  currency: Currency,
): StatPoint[] => {
  let cumulative = 0;
  return months.map((month) => {
    const amount = totalsByMonth[month]?.[currency] ?? 0;
    cumulative = Math.round((cumulative + amount) * 100) / 100;
    const date = dayjs(`${month}-01`);
    return { key: month, date, label: formatMonth(month), amount, cumulative };
  });
};

/** Cumulative spend in `currency` up to and including day `throughDay` of a month. */
export const spentThroughDay = (
  byDay: MonthAggregate["byDay"] | undefined,
  currency: Currency,
  throughDay: number,
): number => {
  let sum = 0;
  for (const [dd, amounts] of Object.entries(byDay ?? {})) {
    if (Number(dd) <= throughDay) sum += amounts[currency] ?? 0;
  }
  return Math.round(sum * 100) / 100;
};

export type Insights = {
  topCategory?: Share;
  /** This month so far vs the same point last month (null when last month had nothing). */
  vsLastMonth: { current: number; previous: number; change: number | null } | null;
  noSpendDays: number;
  elapsed: number;
};

export const buildInsights = ({
  month,
  today,
  currency,
  agg,
  previous,
  categories,
}: {
  month: string;
  today: string;
  currency: Currency;
  agg: MonthAggregate;
  previous?: Pick<LedgerMonth, "byDay"> | null;
  categories: ReadonlyArray<LedgerCategory>;
}): Insights => {
  const elapsed = elapsedDays(month, today);
  const spentDays = Object.entries(agg.byDay).filter(
    ([dd, amounts]) => Number(dd) <= elapsed && Object.values(amounts).some((v) => (v ?? 0) > 0),
  ).length;

  let vsLastMonth: Insights["vsLastMonth"] = null;
  if (elapsed > 0 && previous) {
    // Compare like for like: the same number of days into the previous month.
    const prevDays = dayjs(`${shiftMonth(month, -1)}-01`).daysInMonth();
    const previousSpend = spentThroughDay(previous.byDay, currency, Math.min(elapsed, prevDays));
    const current = spentThroughDay(agg.byDay, currency, elapsed);
    vsLastMonth = {
      current,
      previous: previousSpend,
      change: previousSpend > 0 ? (current - previousSpend) / previousSpend : null,
    };
  }

  return {
    topCategory: categoryShares(agg, currency, categories)[0],
    vsLastMonth,
    noSpendDays: Math.max(0, elapsed - spentDays),
    elapsed,
  };
};

// ---------------------------------------------------------------------------
// Budgets: standing monthly amounts per category and currency (never converted).
// ---------------------------------------------------------------------------

/** Budgets in one currency for active categories. */
export const budgetsFor = (
  categories: ReadonlyArray<LedgerCategory>,
  currency: Currency,
): { total: number; byCategory: Record<string, number> } => {
  const byCategory: Record<string, number> = {};
  for (const c of categories) {
    const amount = c.budget?.[currency];
    if (!c.archived && amount && amount > 0) byCategory[c.id] = amount;
  }
  const total = Object.values(byCategory).reduce((sum, n) => sum + n, 0);
  return { total: Math.round(total * 100) / 100, byCategory };
};

export type BudgetRow = Share & {
  budget?: number;
  over: boolean;
  /** One-offs in it: not in `amount`, which is what counts against the budget. */
  oneOff?: number;
};

/**
 * Category shares with budgets merged in. Budgeted categories with nothing spent yet are
 * included (at 0) so you can see what's left in them. Amounts are everyday spending: a
 * category's one-offs ride along in `oneOff` (a category with only those, at 0).
 */
export const categoryBudgetRows = (
  agg: Pick<MonthAggregate, "byCategory" | "oneOffByCategory">,
  currency: Currency,
  categories: ReadonlyArray<LedgerCategory>,
): BudgetRow[] => {
  const { byCategory: budgets } = budgetsFor(categories, currency);
  const oneOffIn = (id: string) => {
    const n = agg.oneOffByCategory?.[id]?.[currency] ?? 0;
    return n > 0 ? { oneOff: n } : {};
  };
  const everyday = agg.oneOffByCategory ? { byCategory: everydayByCategory(agg) } : agg;
  const rows: BudgetRow[] = categoryShares(everyday, currency, categories).map((s) => ({
    ...s,
    budget: budgets[s.id],
    over: budgets[s.id] !== undefined && s.amount > budgets[s.id],
    ...oneOffIn(s.id),
  }));
  const ids = new Set([
    ...Object.keys(budgets),
    ...Object.keys(agg.oneOffByCategory ?? {}).filter((id) => "oneOff" in oneOffIn(id)),
  ]);
  for (const id of ids) {
    if (!rows.some((r) => r.id === id)) {
      rows.push({
        id,
        name: resolveCategory(id, categories).name,
        amount: 0,
        share: 0,
        budget: budgets[id],
        over: false,
        ...oneOffIn(id),
      });
    }
  }
  return inCategoryOrder(rows, categories);
};

/** How the "by category" rows are ordered on the stats pages. */
export type CategorySort = "order" | "amount" | "pace";

export type SortedCategoryRow = BudgetRow & {
  /**
   * Budgeted rows: spending against what the budget allows so far (1 is on pace). An
   * everyday budget is spread over the days, so it's judged against the share of the
   * period gone by; a fixed cost is paid in one go, so it's simply its share used.
   */
  pace?: number;
};

/**
 * The category rows in the chosen order (they arrive in Categories-panel order, which
 * breaks ties): "amount" puts the most spent first; "pace" puts the budgets furthest
 * ahead of the calendar first, then unbudgeted rows by amount.
 */
export const sortCategoryRows = (
  rows: ReadonlyArray<BudgetRow>,
  sort: CategorySort,
  {
    categories,
    elapsedShare,
  }: {
    categories: ReadonlyArray<LedgerCategory>;
    /** How much of the period has gone by (0–1); past periods are 1. */
    elapsedShare: number;
  },
): SortedCategoryRow[] => {
  const share = elapsedShare > 0 ? Math.min(elapsedShare, 1) : 1;
  const withPace: SortedCategoryRow[] = rows.map((row) => {
    if (row.budget === undefined || row.budget <= 0) return { ...row };
    const fixed = isFixedCategory(categories.find((c) => c.id === row.id) ?? { id: row.id });
    return { ...row, pace: row.amount / (row.budget * (fixed ? 1 : share)) };
  });
  if (sort === "amount") return withPace.sort((a, b) => b.amount - a.amount);
  if (sort === "pace") {
    return withPace.sort((a, b) => {
      if (a.pace !== undefined && b.pace !== undefined) return b.pace - a.pace;
      if (a.pace !== undefined) return -1;
      if (b.pace !== undefined) return 1;
      return b.amount - a.amount;
    });
  }
  return withPace;
};

/** How much of `month` has gone by as of `today`, 0–1 (1 for past months). */
export const monthElapsedShare = (month: string, today: string): number =>
  elapsedDays(month, today) / dayjs(`${month}-01`).daysInMonth();

/** A budget meter's part: a category's (or the grouped others') spending, in its fill. */
export type BudgetMeterSegment = { id: string; label: string; amount: number; slot: BarSegment };

/**
 * The budget meter's segments: what counted against the budget, by category, in the same
 * fills as the category bar and share rows (`segmentOf`). Against a monthly total all
 * spending counts; otherwise only categories with a budget do (`rows` says which). The
 * categories outside the bar's top few are grouped as one "other categories" part.
 */
export const budgetMeterSegments = (
  rows: ReadonlyArray<BudgetRow>,
  segmentOf: ReadonlyMap<string, BarSegment>,
  isTotal: boolean,
): BudgetMeterSegment[] => {
  const counted = rows.filter((r) => r.amount > 0 && (isTotal || r.budget !== undefined));
  const own = counted
    .filter((r) => segmentOf.get(r.id) !== "rest" && segmentOf.has(r.id))
    .sort((a, b) => (segmentOf.get(a.id) as number) - (segmentOf.get(b.id) as number))
    .map((r) => ({ id: r.id, label: r.name, amount: r.amount, slot: segmentOf.get(r.id)! }));
  const rest = counted
    .filter((r) => !own.some((o) => o.id === r.id))
    .reduce((sum, r) => sum + r.amount, 0);
  return rest > 0
    ? [...own, { id: "__rest", label: "other categories", amount: rest, slot: "rest" }]
    : own;
};

export type BudgetSummary = {
  /** The monthly total, else the sum of category budgets, in this currency. */
  budget: number;
  /** All spending with a monthly total; spending in budgeted categories without one. */
  spent: number;
  /** Set when the budget is a monthly total rather than the categories' sum. */
  isTotal: boolean;
  /** Category budgets' sum (with a total, how much of it the categories claim). */
  allocated: number;
  remaining: number; // negative when over
  used: number; // spent / budget
  over: boolean;
  /** Days left including today (current month only). */
  daysLeft: number | null;
  /**
   * What's left per remaining day (current month, not yet over). Fixed costs are set
   * aside at their budget, so it's what's left for everyday spending.
   */
  perDayLeft: number | null;
  /**
   * End-of-month spend (current month only): fixed costs at their budget (or what was
   * spent, if more), everything else at the current daily pace.
   */
  projected: number | null;
  /**
   * Everyday (non-fixed) spending against the discretionary budget's share of the days
   * elapsed: 1 is on pace. Null when only fixed costs have budgets.
   */
  pace: number | null;
  /**
   * Set aside for fixed costs (rent, bills): each at its budget, or (unbudgeted, under a
   * monthly total) last month's spend in it, or what it has cost, whichever is larger.
   * 0 when the log has no fixed costs in its budget.
   */
  fixedSetAside: number;
  /** What fixed costs have actually cost so far (within fixedSetAside unless one ran over). */
  fixedSpent: number;
  /**
   * What the month's one-offs came to (isOneOff): in no figure above, as if set aside at
   * exactly their cost. 0 when there are none.
   */
  oneOff: number;
  /**
   * The discretionary budget: everything but fixed costs. What the budget meter's caption,
   * the buddy and luck judge; the total above is still what the month cost.
   */
  discretionary: {
    budget: number;
    spent: number;
    remaining: number; // negative when over
    used: number; // spent / budget (1 once anything is spent with nothing left after fixed costs)
    over: boolean;
    /** End-of-month everyday spend at the current pace (current month only). */
    projected: number | null;
  };
};

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Overall budget position for one currency, or null when nothing is budgeted in it. A
 * monthly total, when set, is the budget (see budgetLines).
 */
export const budgetSummary = ({
  month,
  today,
  currency,
  agg,
  categories,
  totals,
  previous,
}: {
  month: string;
  today: string;
  currency: Currency;
  agg: Pick<MonthAggregate, "byCategory" | "oneOffByCategory" | "sublogFixedByCategory">;
  categories: ReadonlyArray<LedgerCategory>;
  /** The log's monthly totals (Ledger.monthlyBudget), as they stood in `month`. */
  totals?: CurrencyAmounts;
  /**
   * The month before, for setting aside unbudgeted fixed costs at what they cost then
   * (budgetLines; needed only when needsLastMonth). Without it, what they've cost so far.
   */
  previous?: Pick<
    MonthAggregate,
    "byCategory" | "oneOffByCategory" | "sublogFixedByCategory"
  > | null;
}): BudgetSummary | null => {
  const { total: allocated, byCategory } = budgetsFor(categories, currency);
  const monthlyTotal = totalIn(totals, currency);
  const fixed = fixedCategoryIds(categories);
  const {
    lines,
    spentIn,
    isFixed,
    budget: total,
    oneOff,
  } = budgetLines({
    budgets: Object.entries(byCategory),
    total: monthlyTotal,
    byCategory: agg.byCategory,
    oneOffByCategory: agg.oneOffByCategory,
    currency,
    fixedIds: fixed,
    previousByCategory: previous?.byCategory,
    previousOneOffByCategory: previous?.oneOffByCategory,
    sublogFixedByCategory: agg.sublogFixedByCategory,
    previousSublogFixedByCategory: previous?.sublogFixedByCategory,
  });
  if (total <= 0) return null;

  const daysInMonth = dayjs(`${month}-01`).daysInMonth();
  const isCurrent = month === today.slice(0, 7);
  const elapsed = elapsedDays(month, today);
  const daysLeft = isCurrent ? daysInMonth - elapsed + 1 : null;

  const pace = budgetPace({
    budgets: lines,
    total,
    isFixed,
    spentIn,
    elapsed,
    days: daysInMonth,
  });
  const { spent } = pace;
  const remaining = r2(total - spent);
  const discretionaryLeft = r2(pace.discretionaryBudget - pace.flexibleSpent);
  // With everyday budgets, what's left of those; with only fixed ones, what's left of the whole.
  // (Never more than is left overall: fixed costs count at least at what they cost.)
  const everydayLeft = pace.flexibleBudget > 0 ? discretionaryLeft : remaining;
  const projected = isCurrent && elapsed > 0 ? pace.projected : null;

  return {
    budget: total,
    spent,
    isTotal: monthlyTotal !== null,
    allocated,
    remaining,
    used: spent / total,
    over: spent > total,
    daysLeft,
    perDayLeft:
      isCurrent && remaining > 0 && daysLeft ? r2(Math.max(0, everydayLeft) / daysLeft) : null,
    projected,
    pace: elapsed > 0 ? pace.pace : null,
    fixedSetAside: pace.committed,
    fixedSpent: r2(pace.spent - pace.flexibleSpent),
    oneOff,
    discretionary: {
      budget: pace.discretionaryBudget,
      spent: pace.flexibleSpent,
      remaining: discretionaryLeft,
      // Nothing left after fixed costs: any spending is all of it (and `over`).
      used:
        pace.discretionaryBudget > 0
          ? pace.flexibleSpent / pace.discretionaryBudget
          : pace.flexibleSpent > 0
            ? 1
            : 0,
      over: pace.flexibleSpent > pace.discretionaryBudget,
      projected: projected === null ? null : r2(projected - pace.committed),
    },
  };
};

/**
 * The biggest category that isn't a fixed cost (what the buddy calls "our favourite"),
 * one-offs and sublogs' fixed costs left out.
 */
export const topFlexibleCategory = (
  agg: Pick<MonthAggregate, "byCategory" | "oneOffByCategory" | "sublogFixedByCategory">,
  currency: Currency,
  categories: ReadonlyArray<LedgerCategory>,
): Share | undefined => {
  const everyday = everydayByCategory(agg);
  for (const [id, amounts] of Object.entries(agg.sublogFixedByCategory ?? {})) {
    const row = everyday[id];
    if (!row) continue;
    for (const [c, n] of Object.entries(amounts)) {
      if (row[c] !== undefined) row[c] = r2(row[c] - (n ?? 0));
    }
  }
  return categoryShares({ byCategory: everyday }, currency, categories).find(
    (s) => !isFixedCategory(categories.find((c) => c.id === s.id) ?? { id: s.id }),
  );
};
