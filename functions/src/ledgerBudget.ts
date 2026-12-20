/**
 * Budget alerts for financial logs: pure helpers for recomputeLedgerMonth. Budgets are
 * monthly, per category and per currency, and never converted (see budgetsFor and
 * budgetSummary in src/utils/ledgerStats.ts, which this mirrors).
 *
 * Alerts fire for the month's total in each currency, and for each budgeted category.
 * Every alert reaches the inbox; category alerts are pushed and emailed only for people
 * who opt in (budget_category). Each has a fixed id per month,
 * so it goes out at most once:
 * - approaching: 80% of a budget spent;
 * - exceeded: over it (sent instead of "approaching" when one entry jumps past both);
 * - projected: the total only, on pace to finish the month over budget. At most twice
 *   a month (from day 7, then again from day 16), so early-month noise doesn't count.
 *
 * Dependency-free so it can be unit tested from the root Vitest run.
 */

import { everydayByCategory, oneOffsIn, SUBLOG_FIXED_LINE } from "./ledgerAggregate";

export const APPROACHING_AT = 0.8;
export const PROJECTION_FROM_DAY = 7;
export const SECOND_PROJECTION_FROM_DAY = 16;

const HOUR_MS = 3_600_000;

const r2 = (n: number) => Math.round(n * 100) / 100;

export type BudgetCategory = {
  id: string;
  name?: string;
  archived?: boolean;
  /** A fixed cost (rent, bills). Unset falls back to DEFAULT_FIXED_IDS. */
  fixed?: boolean;
  budget?: { [currency: string]: number | undefined };
  /** A sublog's linked line (ledgerRollup's SublogMarker); with unlinkedAt, past months only. */
  sublog?: { linkId?: unknown; unlinkedAt?: unknown } | null;
};

/** Default categories that are fixed costs unless a log says otherwise. */
export const DEFAULT_FIXED_IDS: ReadonlyArray<string> = ["housing", "utilities"];

/**
 * Fixed costs count toward the budget like anything else, but they're paid in lumps
 * (rent on the 1st), so pace and projections treat their budget as already committed
 * rather than extrapolating from them. An explicit `fixed: false` overrides the default.
 *
 * A line linked to a sublog is never fixed itself, whatever it says: the sublog's own
 * categories decide, and its roll-ups carry the fixed part (sublogFixedByCategory).
 */
export const isFixedCategory = (c: Pick<BudgetCategory, "id" | "fixed" | "sublog">): boolean =>
  c.sublog && !c.sublog.unlinkedAt ? false : (c.fixed ?? DEFAULT_FIXED_IDS.includes(c.id));

/** The ids of a log's fixed categories (archived ones too: their spending is still fixed). */
export const fixedCategoryIds = (
  categories: ReadonlyArray<Pick<BudgetCategory, "id" | "fixed" | "sublog">>,
): ReadonlySet<string> => new Set(categories.filter(isFixedCategory).map((c) => c.id));

type ByCategory = {
  [categoryId: string]: { [currency: string]: number | undefined } | undefined;
};

/**
 * Per-currency totals less the spending in fixed categories (a sublog's included) and
 * one-offs: what was spent on everyday things (the find chance's history and anything
 * else that judges habits).
 */
export const totalsLessFixed = (
  totals: { [currency: string]: number | undefined } | undefined,
  byCategory: ByCategory | undefined,
  fixedIds: ReadonlySet<string>,
  /** The month's one-offs (MonthAggregate.oneOffByCategory). */
  oneOffByCategory?: ByCategory,
  /** Its sublogs' fixed costs (MonthAggregate.sublogFixedByCategory). */
  sublogFixedByCategory?: ByCategory,
): { [currency: string]: number } => {
  const out: { [currency: string]: number } = {};
  for (const [currency, amount] of Object.entries(totals ?? {})) {
    if (typeof amount === "number") out[currency] = amount;
  }
  const take = (amounts: ByCategory[string]) => {
    for (const [currency, amount] of Object.entries(amounts ?? {})) {
      if (out[currency] === undefined || typeof amount !== "number") continue;
      out[currency] = Math.max(0, r2(out[currency] - amount));
    }
  };
  for (const id of fixedIds) take(byCategory?.[id]);
  // A one-off in a fixed category is already out with the rest of it.
  for (const [id, amounts] of Object.entries(oneOffByCategory ?? {})) {
    if (!fixedIds.has(id)) take(amounts);
  }
  for (const [id, amounts] of Object.entries(sublogFixedByCategory ?? {})) {
    if (!fixedIds.has(id)) take(amounts);
  }
  return out;
};

/** The budget line a linked line's sublog fixed costs are set aside on (budgetLines). */
export const sublogFixedLine = (categoryId: string) => `${categoryId}${SUBLOG_FIXED_LINE}`;

export type BudgetPace = {
  /** All budgeted categories. */
  budget: number;
  spent: number;
  /** Budgeted flexible (non-fixed) categories only. */
  flexibleBudget: number;
  flexibleSpent: number;
  /** Set aside for fixed costs: each fixed line at the larger of its amount and what was spent. */
  committed: number;
  /**
   * The discretionary budget: the whole budget less what fixed costs take (so a fixed cost
   * that runs over leaves less for everything else). Flexible spending is measured by it.
   */
  discretionaryBudget: number;
  /** End-of-month spend: fixed categories at the larger of budget and spent, the rest at pace. */
  projected: number;
  /** Flexible spending against the discretionary budget's share for the days elapsed (1 = on pace). Null with no discretionary budget. */
  pace: number | null;
};

/**
 * Pace and projection for one currency's budgets. Shared with the client's
 * budgetSummary (src/utils/ledgerStats.ts), so the buddy, stats and alerts agree.
 */
export const budgetPace = ({
  budgets,
  total,
  isFixed,
  spentIn,
  elapsed,
  days,
}: {
  /** Budgeted category id → monthly budget, in one currency. */
  budgets: Iterable<[string, number]>;
  /** What spending is measured against (budgetLines' budget); defaults to the lines' sum. */
  total?: number;
  isFixed: (categoryId: string) => boolean;
  spentIn: (categoryId: string) => number;
  /** Days elapsed, including today (at least 1). */
  elapsed: number;
  days: number;
}): BudgetPace => {
  let budget = 0;
  let spent = 0;
  let flexibleBudget = 0;
  let flexibleSpent = 0;
  let committed = 0;
  for (const [id, amount] of budgets) {
    const inCategory = spentIn(id);
    budget += amount;
    spent += inCategory;
    if (isFixed(id)) {
      committed += Math.max(amount, inCategory);
    } else {
      flexibleBudget += amount;
      flexibleSpent += inCategory;
    }
  }
  const e = Math.max(1, elapsed);
  const discretionaryBudget = Math.max(0, r2((total ?? budget) - committed));
  return {
    budget: r2(budget),
    spent: r2(spent),
    flexibleBudget: r2(flexibleBudget),
    flexibleSpent: r2(flexibleSpent),
    committed: r2(committed),
    discretionaryBudget,
    projected: r2(committed + (flexibleSpent / e) * days),
    // No everyday allowance: nothing to judge by, unless something was spent anyway (a
    // monthly total that fixed costs already use up), which is over any pace.
    pace:
      discretionaryBudget > 0
        ? r2(flexibleSpent) / (discretionaryBudget * (e / days))
        : flexibleSpent > 0
          ? Infinity
          : null,
  };
};

/** Id of the budget line for the part of a monthly total no category budget claims. */
export const UNALLOCATED = "__unallocated";

/** The largest budget or total the app accepts (MAX_BUDGET in src/utils/ledgerCategories.ts). */
export const MAX_BUDGET_AMOUNT = 1_000_000_000;

/**
 * Whether a stored value is a usable budget amount. Ledgers are written by members, so
 * read-side code checks rather than trusting the type.
 */
export const isBudgetAmount = (amount: unknown): amount is number =>
  typeof amount === "number" &&
  Number.isFinite(amount) &&
  amount > 0 &&
  amount <= MAX_BUDGET_AMOUNT;

/** A log's monthly totals (expected income, or a spending cap), per currency. */
export type MonthlyTotals = { [currency: string]: number | undefined };

/** The monthly total in one currency, if one is set. */
export const totalIn = (totals: MonthlyTotals | undefined, currency: string): number | null => {
  const amount: unknown = totals?.[currency];
  return isBudgetAmount(amount) ? amount : null;
};

/**
 * One currency's budget lines, ready for budgetPace. Without a monthly total they're the
 * category budgets, and spending in unbudgeted categories doesn't count. With one, the
 * total is the budget: whatever the categories don't claim becomes one more everyday
 * line (UNALLOCATED) that collects spending in categories without a budget, so all
 * spending counts against the total.
 *
 * A fixed category without a budget is never everyday spending: with a total, it gets a
 * line of its own, set aside at last month's spending in it (`previousByCategory`), and
 * budgetPace commits the larger of that and what's been spent (so with no history, what
 * it has cost so far).
 *
 * One-offs (isOneOff) come out of their categories (everydayByCategory) and onto no
 * line: like a fixed cost set aside at exactly what it cost, they never count against a
 * category's budget, the total or what's left for everyday spending.
 *
 * A sublog's fixed costs (`sublogFixedByCategory`) come out of its linked line onto a
 * fixed line of their own (sublogFixedLine), set aside at last month's: taken from the
 * linked line's budget when it has one (never more than all of it), or, with a total and
 * no budget for the line, a line of its own as an unbudgeted fixed category gets. With
 * neither, the line's spending doesn't count, as for any unbudgeted category. Lines
 * budgetPace must treat as fixed are `isFixed`'s.
 */
export const budgetLines = ({
  budgets,
  total,
  byCategory: spending,
  oneOffByCategory,
  currency,
  fixedIds,
  previousByCategory,
  previousOneOffByCategory,
  sublogFixedByCategory,
  previousSublogFixedByCategory,
}: {
  /** Budgeted category id → monthly budget, in this currency. */
  budgets: Iterable<[string, number]>;
  total: number | null;
  /** The month's spending per category (MonthAggregate.byCategory), one-offs included. */
  byCategory: ByCategory;
  /** The month's one-offs (MonthAggregate.oneOffByCategory). */
  oneOffByCategory?: ByCategory;
  currency: string;
  /** The log's fixed categories (fixedCategoryIds). */
  fixedIds?: ReadonlySet<string>;
  /** Last month's spending per category, for unbudgeted fixed costs' set-asides. */
  previousByCategory?: ByCategory;
  previousOneOffByCategory?: ByCategory;
  /** The month's sublog fixed costs (MonthAggregate.sublogFixedByCategory). */
  sublogFixedByCategory?: ByCategory;
  /** Last month's, for their set-asides. */
  previousSublogFixedByCategory?: ByCategory;
}): {
  lines: Map<string, number>;
  spentIn: (id: string) => number;
  /** Whether a line is a fixed cost, for budgetPace: fixed categories and sublogs' fixed lines. */
  isFixed: (id: string) => boolean;
  /** What spending is measured against: the total if set, else the categories' sum. */
  budget: number;
  /** What the month's one-offs came to, counted on no line. */
  oneOff: number;
} => {
  const lines = new Map(budgets);
  const byCategory = everydayByCategory({ byCategory: spending, oneOffByCategory });
  const oneOff = oneOffsIn({ oneOffByCategory }, currency);

  // Sublogs' fixed costs, each off its linked line onto a fixed line of its own.
  const fixedPart = new Map<string, number>();
  const partLines = new Map<string, string>();
  const partIds = new Set([
    ...Object.keys(sublogFixedByCategory ?? {}),
    ...Object.keys(previousSublogFixedByCategory ?? {}),
  ]);
  for (const id of partIds) {
    if (fixedIds?.has(id)) continue; // a fixed line is out whole already
    const now = sublogFixedByCategory?.[id]?.[currency] ?? 0;
    const lastMonth = Math.max(0, previousSublogFixedByCategory?.[id]?.[currency] ?? 0);
    if (now === 0 && lastMonth === 0) continue;
    const budget = lines.get(id);
    if (budget !== undefined) {
      const setAside = r2(Math.min(budget, lastMonth));
      lines.set(id, r2(budget - setAside));
      lines.set(sublogFixedLine(id), setAside);
    } else if (total !== null) {
      lines.set(sublogFixedLine(id), r2(lastMonth));
    } else {
      continue;
    }
    fixedPart.set(id, now);
    partLines.set(sublogFixedLine(id), id);
  }
  const spentInCategory = (id: string) => {
    const part = partLines.get(id);
    if (part !== undefined) return fixedPart.get(part) ?? 0;
    const spent = byCategory[id]?.[currency] ?? 0;
    return fixedPart.has(id) ? r2(spent - (fixedPart.get(id) ?? 0)) : spent;
  };
  const isFixed = (id: string) => !!fixedIds?.has(id) || partLines.has(id);
  if (total === null) {
    const allocated = r2([...lines.values()].reduce((s, n) => s + n, 0));
    return { lines, spentIn: spentInCategory, isFixed, budget: allocated, oneOff };
  }

  const previous = previousByCategory
    ? everydayByCategory({
        byCategory: previousByCategory,
        oneOffByCategory: previousOneOffByCategory,
      })
    : undefined;
  for (const id of fixedIds ?? []) {
    if (lines.has(id)) continue;
    const lastMonth = previous?.[id]?.[currency] ?? 0;
    if (lastMonth > 0 || spentInCategory(id) > 0) lines.set(id, r2(lastMonth));
  }
  const allocated = r2([...lines.values()].reduce((s, n) => s + n, 0));
  lines.set(UNALLOCATED, r2(Math.max(0, total - allocated)));
  const unbudgeted = r2(
    Object.keys(byCategory)
      .filter((id) => !lines.has(id))
      .reduce((s, id) => s + spentInCategory(id), 0),
  );
  return {
    lines,
    spentIn: (id) => (id === UNALLOCATED ? unbudgeted : spentInCategory(id)),
    isFixed,
    budget: total,
    oneOff,
  };
};

/**
 * Whether working out `currency`'s budget needs last month's spending (budgetLines sets
 * these aside at last month's spend): a monthly total is set and some fixed category has
 * no budget of its own in it, or a line that is (or was) a sublog counts, under a total
 * or a budget of its own, as its sublog's fixed costs might. Lets callers skip reading
 * last month otherwise.
 */
export const needsLastMonth = (
  categories: ReadonlyArray<BudgetCategory>,
  totals: MonthlyTotals | undefined,
  currency?: string,
): boolean => {
  const currencies =
    currency !== undefined
      ? [currency]
      : [
          ...Object.keys(totals ?? {}),
          ...categories.flatMap((c) => (c.sublog ? Object.keys(c.budget ?? {}) : [])),
        ];
  return currencies.some((c) => {
    const hasTotal = totalIn(totals, c) !== null;
    return categories.some((cat) =>
      cat.sublog
        ? hasTotal || isBudgetAmount(cat.budget?.[c])
        : hasTotal && isFixedCategory(cat) && !isBudgetAmount(cat.budget?.[c]),
    );
  });
};

export type BudgetAlertType = "budget_approaching" | "budget_exceeded" | "budget_projected";

export type BudgetAlert = {
  id: string;
  /** Per-category alerts are pushed and emailed only with the recipient's budget_category on. */
  categoryScoped: boolean;
  data: {
    type: BudgetAlertType;
    groupId: string;
    groupName: string;
    logKind: "ledger";
    month: string;
    currency: string;
    spent: number;
    budget: number;
    projected?: number;
    categoryId?: string;
    categoryName?: string;
  };
};

const utcMonth = (ms: number) => new Date(ms).toISOString().slice(0, 7);

/**
 * Whether `month` is the current month somewhere on Earth: entries are dated in their
 * author's own zone, which can run from UTC-12 to UTC+14.
 */
export const isCurrentMonth = (month: string, now: number): boolean =>
  month === utcMonth(now - 12 * HOUR_MS) || month === utcMonth(now + 14 * HOUR_MS);

const daysIn = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};

/** Days of `month` elapsed at `now`, including today (UTC), clamped to the month. */
export const elapsedDays = (month: string, now: number): number => {
  const today = utcMonth(now);
  if (month < today) return daysIn(month);
  if (month > today) return 1;
  return new Date(now).getUTCDate();
};

/** Budgets in each currency for active categories. */
const budgetsByCurrency = (categories: ReadonlyArray<BudgetCategory>) => {
  const out = new Map<string, Map<string, number>>();
  for (const c of categories) {
    if (c.archived || !c.budget) continue;
    for (const [currency, amount] of Object.entries(c.budget)) {
      if (!amount || amount <= 0) continue;
      if (!out.has(currency)) out.set(currency, new Map());
      out.get(currency)!.set(c.id, amount);
    }
  }
  return out;
};

/** Category budgets by currency, including currencies budgeted only by a monthly total. */
const budgetedCurrencies = (
  categories: ReadonlyArray<BudgetCategory>,
  totals: MonthlyTotals | undefined,
) => {
  const out = budgetsByCurrency(categories);
  for (const currency of Object.keys(totals ?? {})) {
    if (totalIn(totals, currency) !== null && !out.has(currency)) out.set(currency, new Map());
  }
  return out;
};

const alertId = (type: BudgetAlertType, ledgerId: string, month: string, ...rest: string[]) =>
  [type, ledgerId, month, ...rest].join("_");

export const budgetAlerts = ({
  ledgerId,
  ledgerName,
  month,
  categories,
  totals,
  byCategory,
  oneOffByCategory,
  previousByCategory,
  previousOneOffByCategory,
  sublogFixedByCategory,
  previousSublogFixedByCategory,
  now,
}: {
  ledgerId: string;
  ledgerName: string;
  month: string;
  categories: ReadonlyArray<BudgetCategory>;
  /** The log's monthly totals, if any (see budgetLines). */
  totals?: MonthlyTotals;
  /** From the month aggregate: spending per category, per currency. */
  byCategory: { [categoryId: string]: { [currency: string]: number } };
  /** From the month aggregate: its one-offs, which no budget counts. */
  oneOffByCategory?: ByCategory;
  /** Last month's, when needsLastMonth says so (unbudgeted fixed costs' set-asides). */
  previousByCategory?: ByCategory;
  previousOneOffByCategory?: ByCategory;
  /** From the month aggregate: its sublogs' fixed costs (and last month's). */
  sublogFixedByCategory?: ByCategory;
  previousSublogFixedByCategory?: ByCategory;
  now: number;
}): BudgetAlert[] => {
  if (!isCurrentMonth(month, now)) return [];

  const alerts: BudgetAlert[] = [];
  const base = { groupId: ledgerId, groupName: ledgerName, logKind: "ledger" as const, month };
  const elapsed = elapsedDays(month, now);
  const days = daysIn(month);

  const threshold = (
    spent: number,
    budget: number,
    currency: string,
    category?: BudgetCategory,
  ) => {
    const type: BudgetAlertType | null =
      spent > budget
        ? "budget_exceeded"
        : spent >= budget * APPROACHING_AT
          ? "budget_approaching"
          : null;
    if (!type) return;
    alerts.push({
      id: alertId(type, ledgerId, month, currency, ...(category ? [category.id] : [])),
      categoryScoped: !!category,
      data: {
        type,
        ...base,
        currency,
        spent: r2(spent),
        budget: r2(budget),
        ...(category ? { categoryId: category.id, categoryName: category.name ?? "" } : {}),
      },
    });
  };

  const fixed = fixedCategoryIds(categories);
  const everyday = everydayByCategory({ byCategory, oneOffByCategory });

  for (const [currency, budgets] of budgetedCurrencies(categories, totals)) {
    for (const [categoryId, budget] of budgets) {
      threshold(
        everyday[categoryId]?.[currency] ?? 0,
        budget,
        currency,
        categories.find((c) => c.id === categoryId),
      );
    }
    const {
      lines,
      spentIn,
      isFixed,
      budget: total,
    } = budgetLines({
      budgets,
      total: totalIn(totals, currency),
      byCategory,
      oneOffByCategory,
      currency,
      fixedIds: fixed,
      previousByCategory,
      previousOneOffByCategory,
      sublogFixedByCategory,
      previousSublogFixedByCategory,
    });
    const { spent, projected } = budgetPace({
      budgets: lines,
      total,
      isFixed,
      spentIn,
      elapsed,
      days,
    });
    threshold(spent, total, currency);

    // Pace: only while still under budget, and not in the first few days. Fixed costs
    // count at their budget, so rent paid on the 1st doesn't look like a spree.
    if (spent <= total && elapsed >= PROJECTION_FROM_DAY) {
      if (projected > total) {
        const slot = elapsed >= SECOND_PROJECTION_FROM_DAY ? "2" : "1";
        alerts.push({
          id: alertId("budget_projected", ledgerId, month, currency, slot),
          categoryScoped: false,
          data: { type: "budget_projected", ...base, currency, spent, budget: total, projected },
        });
      }
    }
  }
  return alerts;
};

/**
 * How spending in budgeted categories compares with the budget's share for the days
 * elapsed so far: 1 is right on pace, under 1 is under it. The worst budgeted currency
 * counts. Fixed costs are left out (see isFixedCategory). Null when nothing flexible
 * has a budget. Feeds the knick-knack find chance, so it's never shown.
 */
export const budgetPaceRatio = ({
  categories,
  totals,
  byCategory,
  oneOffByCategory,
  previousByCategory,
  previousOneOffByCategory,
  sublogFixedByCategory,
  previousSublogFixedByCategory,
  month,
  now,
}: {
  categories: ReadonlyArray<BudgetCategory>;
  totals?: MonthlyTotals;
  byCategory: { [categoryId: string]: { [currency: string]: number } };
  /** The month's one-offs, which say nothing about pace. */
  oneOffByCategory?: ByCategory;
  /** Last month's spending per category (unbudgeted fixed costs' set-asides). */
  previousByCategory?: ByCategory;
  previousOneOffByCategory?: ByCategory;
  /** Its sublogs' fixed costs, which say nothing about pace either (and last month's). */
  sublogFixedByCategory?: ByCategory;
  previousSublogFixedByCategory?: ByCategory;
  month: string;
  now: number;
}): number | null => {
  const fixed = fixedCategoryIds(categories);
  const elapsed = elapsedDays(month, now);
  const days = daysIn(month);
  let worst: number | null = null;
  for (const [currency, budgets] of budgetedCurrencies(categories, totals)) {
    // Fixed costs don't say anything about pace; currencies with only those are skipped.
    const {
      lines,
      spentIn,
      isFixed,
      budget: total,
    } = budgetLines({
      budgets,
      total: totalIn(totals, currency),
      byCategory,
      oneOffByCategory,
      currency,
      fixedIds: fixed,
      previousByCategory,
      previousOneOffByCategory,
      sublogFixedByCategory,
      previousSublogFixedByCategory,
    });
    const { pace } = budgetPace({
      budgets: lines,
      total,
      isFixed,
      spentIn,
      elapsed,
      days,
    });
    if (pace !== null) worst = Math.max(worst ?? 0, pace);
  }
  return worst;
};

/** Months back that count as spending history, when a log has no budgets. */
export const HISTORY_MONTHS = 3;
/** Months with spending, out of those, needed before history stands in for a budget. */
export const MIN_HISTORY_MONTHS = 2;

/**
 * For logs without budgets: this month's spending so far against an average month
 * from the last few, scaled to the days elapsed. 1 is spending like usual, under 1 is
 * lighter than usual. The worst currency with history counts; currencies with no
 * history are left out. Null until there are enough months to go on. Pass totals less
 * fixed costs (totalsLessFixed): rent on the 1st says nothing about habits.
 */
export const historyPaceRatio = ({
  totals,
  history,
  month,
  now,
}: {
  /** This month's totals per currency. */
  totals: { [currency: string]: number };
  /** Totals for previous months; missing or empty months count as no data. */
  history: ReadonlyArray<{ [currency: string]: number } | undefined>;
  month: string;
  now: number;
}): number | null => {
  const months = history.filter(
    (t): t is { [currency: string]: number } => !!t && Object.values(t).some((v) => v > 0),
  );
  if (months.length < MIN_HISTORY_MONTHS) return null;
  const share = elapsedDays(month, now) / daysIn(month);

  let worst: number | null = null;
  const currencies = new Set(months.flatMap((t) => Object.keys(t)));
  for (const currency of currencies) {
    const usual = months.reduce((sum, t) => sum + (t[currency] ?? 0), 0) / months.length;
    if (usual <= 0) continue;
    const ratio = r2(totals[currency] ?? 0) / (usual * share);
    worst = Math.max(worst ?? 0, ratio);
  }
  return worst;
};
