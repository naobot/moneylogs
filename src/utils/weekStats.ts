import dayjs from "@/utils/configuredDayjs";
import { Currency } from "@/types/user";
import { LedgerCategory, LedgerEntry, LedgerMonth, LedgerRollup } from "@/types/ledger";
import { formatDate } from "@/utils/dateFormat";
import type { BudgetRow, StatPoint } from "@/utils/ledgerStats";
import { aggregateMonth } from "../../functions/src/ledgerAggregate";
import type { SplitLog } from "../../functions/src/splitPlan";
import { isFixedCategory } from "../../functions/src/ledgerBudget";
import type { MergedMonth } from "../../functions/src/ledgerRollup";

const r2 = (n: number) => Math.round(n * 100) / 100;

const addTo = (bucket: Record<string, number>, currency: string, amount: number) => {
  bucket[currency] = r2((bucket[currency] ?? 0) + amount);
};

/**
 * One week as the stats view shows it: its entries, plus each sublog's spending on those
 * days (from its month roll-ups' daily totals), counted on its linked category. Days are
 * keyed "DD" like a month's; a week's seven days never share one. A roll-up only knows its
 * people for the whole month, so sublog spending isn't split by person here.
 */
export const aggregateWeek = (
  days: ReadonlyArray<string>,
  entries: ReadonlyArray<LedgerEntry>,
  rollups: ReadonlyArray<LedgerRollup>,
  log?: SplitLog | null,
): MergedMonth => {
  const inWeek = new Set(days);
  const own = aggregateMonth(
    entries.filter((e) => inWeek.has(e.date)),
    { log },
  );
  const merged: MergedMonth = { ...own, rolledUp: {} };
  for (const r of rollups) {
    if (!r.categoryId) continue;
    for (const day of days) {
      if (day.slice(0, 7) !== r.month) continue;
      const dd = day.slice(8, 10);
      const amounts = r.byDay?.[dd];
      if (!amounts) continue;
      for (const [currency, amount] of Object.entries(amounts)) {
        if (!amount) continue;
        addTo(merged.totals, currency, amount);
        addTo((merged.byCategory[r.categoryId] ??= {}), currency, amount);
        addTo((merged.byDay[dd] ??= {}), currency, amount);
      }
      for (const [currency, amount] of Object.entries(r.oneOffByDay?.[dd] ?? {})) {
        if (!amount) continue;
        addTo(((merged.oneOffByCategory ??= {})[r.categoryId] ??= {}), currency, amount);
      }
      for (const [currency, amount] of Object.entries(r.fixedByDay?.[dd] ?? {})) {
        if (!amount) continue;
        addTo(((merged.sublogFixedByCategory ??= {})[r.categoryId] ??= {}), currency, amount);
      }
      const count = r.countByDay?.[dd] ?? 0;
      if (count > 0) merged.rolledUp[r.categoryId] = (merged.rolledUp[r.categoryId] ?? 0) + count;
    }
  }
  return merged;
};

/** The week's days as a chart series, up to today for the week under way. */
export const weekSeries = (
  days: ReadonlyArray<string>,
  byDay: MergedMonth["byDay"],
  currency: Currency,
  today: string,
): StatPoint[] => {
  const shown = days.filter((d) => d <= today);
  let cumulative = 0;
  return (shown.length > 0 ? shown : days).map((day) => {
    const date = dayjs(day);
    const amount = byDay[day.slice(8, 10)]?.[currency] ?? 0;
    cumulative = r2(cumulative + amount);
    return { key: day, date, label: formatDate(date, { year: false }), amount, cumulative };
  });
};

/** A week's total in one currency from the month summaries' daily totals. */
export const weekTotalFromMonths = (
  days: ReadonlyArray<string>,
  byMonth: Record<string, LedgerMonth | undefined>,
  currency: Currency,
): number =>
  r2(
    days.reduce(
      (sum, day) => sum + (byMonth[day.slice(0, 7)]?.byDay?.[day.slice(8, 10)]?.[currency] ?? 0),
      0,
    ),
  );

/**
 * How much of what was spent fell on Saturdays and Sundays, over the days that have
 * happened. Null until a weekend day has gone by or while nothing's been spent.
 */
export const weekendShare = (
  days: ReadonlyArray<string>,
  byDay: MergedMonth["byDay"],
  currency: Currency,
  today: string,
): number | null => {
  const past = days.filter((d) => d <= today);
  const isWeekend = (d: string) => [0, 6].includes(dayjs(d).day());
  if (!past.some(isWeekend)) return null;
  let total = 0;
  let weekend = 0;
  for (const d of past) {
    const amount = byDay[d.slice(8, 10)]?.[currency] ?? 0;
    total += amount;
    if (isWeekend(d)) weekend += amount;
  }
  return total > 0 ? weekend / total : null;
};

/**
 * The everyday budget closest to (or furthest past) its limit, for "dining out is ¥ 1,400
 * under its budget". Fixed costs are left out: paid in full, they sit at their budget by
 * design. Null when no everyday category with a budget has spending.
 */
export const tightestBudget = (
  rows: ReadonlyArray<BudgetRow>,
  categories: ReadonlyArray<LedgerCategory>,
): (BudgetRow & { budget: number }) | null => {
  const fixed = new Set(categories.filter(isFixedCategory).map((c) => c.id));
  const candidates = rows.filter(
    (r): r is BudgetRow & { budget: number } =>
      r.budget !== undefined && r.budget > 0 && r.amount > 0 && !fixed.has(r.id),
  );
  if (candidates.length === 0) return null;
  return candidates.reduce((a, b) => (b.amount / b.budget > a.amount / a.budget ? b : a));
};
