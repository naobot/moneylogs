import { CurrencyAmounts, LedgerCategory, LedgerMonth, LedgerRollup } from "@/types/ledger";
import { isFixedCategory } from "@/utils/ledgerCategories";
import { isOneOff, ONE_OFF_LINE, PAYMENTS_CATEGORY } from "../../functions/src/ledgerAggregate";

/**
 * Leaving fixed costs (rent, bills: paid in one go) and one-offs out of the stats graphs,
 * so a rent day or a new laptop doesn't flatten every other bar. Totals, budgets and
 * categories still count them. One-offs go with fixed costs: ONE_OFF_LINE in the hidden
 * ids (chartHiddenIds) stands for them.
 */

/** The ids of the categories marked fixed. */
export const fixedIdsOf = (categories: ReadonlyArray<LedgerCategory>): ReadonlySet<string> =>
  new Set(categories.filter(isFixedCategory).map((c) => c.id));

/** Entries outside the hidden categories, and not one-offs while those are hidden. */
export const withoutFixed = <T extends { categoryId: string; oneOff?: unknown; kind?: unknown }>(
  list: ReadonlyArray<T>,
  hidden: ReadonlySet<string>,
): ReadonlyArray<T> =>
  hidden.size
    ? list.filter((x) => !hidden.has(x.categoryId) && !(hidden.has(ONE_OFF_LINE) && isOneOff(x)))
    : list;

const round2 = (n: number) => Math.round(n * 100) / 100;

const less = (amounts: CurrencyAmounts | undefined, take: CurrencyAmounts | undefined) => {
  const out: CurrencyAmounts = { ...amounts };
  for (const [currency, n] of Object.entries(take ?? {})) {
    const c = currency as keyof CurrencyAmounts;
    out[c] = round2((out[c] ?? 0) - (n ?? 0));
  }
  return out;
};

/**
 * Sublog roll-ups outside the hidden lines, each less its one-offs while those are hidden
 * (out of its totals, days, line and who spent them).
 */
export const rollupsWithoutFixed = (
  rollups: ReadonlyArray<LedgerRollup>,
  hidden: ReadonlySet<string>,
): ReadonlyArray<LedgerRollup> =>
  withoutFixed(rollups, hidden).map((r) => {
    if (!hidden.has(ONE_OFF_LINE) || !r.oneOffByCategory) return r;
    const oneOffs = r.oneOffByCategory[r.categoryId];
    const byDay = { ...r.byDay };
    for (const [day, amounts] of Object.entries(r.oneOffByDay ?? {})) {
      byDay[day] = less(byDay[day], amounts);
    }
    const byMember = { ...r.byMember };
    for (const [uid, amounts] of Object.entries(r.oneOffByMember ?? {})) {
      byMember[uid] = less(byMember[uid], amounts);
    }
    return {
      ...r,
      totals: less(r.totals, oneOffs),
      byMember,
      byCategory: { ...r.byCategory, [r.categoryId]: less(r.byCategory[r.categoryId], oneOffs) },
      byDay,
    };
  });

/**
 * A month summary's totals less its hidden categories, and its one-offs while those are
 * hidden, per currency (for graphs built from month summaries, which only split spending
 * by category).
 */
export const totalsWithoutFixed = (
  month: Pick<LedgerMonth, "totals" | "byCategory" | "oneOffByCategory"> | undefined,
  hidden: ReadonlySet<string>,
): CurrencyAmounts | undefined => {
  if (!month || !hidden.size) return month?.totals;
  const totals: CurrencyAmounts = { ...month.totals };
  const take = (amounts: CurrencyAmounts | undefined) => {
    for (const [currency, amount] of Object.entries(amounts ?? {})) {
      const c = currency as keyof CurrencyAmounts;
      totals[c] = Math.max(0, round2((totals[c] ?? 0) - (amount ?? 0)));
    }
  };
  for (const id of hidden) take(month.byCategory?.[id]);
  // A one-off in a hidden category is already out with it.
  if (hidden.has(ONE_OFF_LINE)) {
    for (const [id, amounts] of Object.entries(month.oneOffByCategory ?? {})) {
      if (!hidden.has(id)) take(amounts);
    }
  }
  return totals;
};

const NO_IDS: ReadonlySet<string> = new Set();

/**
 * The category ids the stats graphs leave out: fixed ones and one-offs (ONE_OFF_LINE)
 * while fixed costs are hidden, and loans & paybacks (split costs) while those are.
 */
export const chartHiddenIds = (
  fixed: ReadonlySet<string>,
  fixedShown: boolean,
  paymentsShown: boolean,
): ReadonlySet<string> =>
  fixedShown && paymentsShown
    ? NO_IDS
    : new Set([
        ...(fixedShown ? [] : [...fixed, ONE_OFF_LINE]),
        ...(paymentsShown ? [] : [PAYMENTS_CATEGORY]),
      ]);
