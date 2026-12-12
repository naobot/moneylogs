import { CurrencyAmounts, LedgerCategory, LedgerMonth } from "@/types/ledger";
import { isFixedCategory } from "@/utils/ledgerCategories";
import { PAYMENTS_CATEGORY } from "../../functions/src/ledgerAggregate";

/**
 * Leaving fixed costs (rent, bills: paid in one go) out of the stats graphs, so a rent day
 * doesn't flatten every other bar. Totals, budgets and categories still count them.
 */

/** The ids of the categories marked fixed. */
export const fixedIdsOf = (categories: ReadonlyArray<LedgerCategory>): ReadonlySet<string> =>
  new Set(categories.filter(isFixedCategory).map((c) => c.id));

/** Entries (or sublog roll-ups) outside the fixed categories. */
export const withoutFixed = <T extends { categoryId: string }>(
  list: ReadonlyArray<T>,
  fixed: ReadonlySet<string>,
): ReadonlyArray<T> => (fixed.size ? list.filter((x) => !fixed.has(x.categoryId)) : list);

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * A month summary's totals less its fixed categories, per currency (for graphs built from
 * month summaries, which only split spending by category).
 */
export const totalsWithoutFixed = (
  month: Pick<LedgerMonth, "totals" | "byCategory"> | undefined,
  fixed: ReadonlySet<string>,
): CurrencyAmounts | undefined => {
  if (!month || !fixed.size) return month?.totals;
  const totals: CurrencyAmounts = { ...month.totals };
  for (const id of fixed) {
    for (const [currency, amount] of Object.entries(month.byCategory?.[id] ?? {})) {
      const c = currency as keyof CurrencyAmounts;
      totals[c] = Math.max(0, round2((totals[c] ?? 0) - (amount ?? 0)));
    }
  }
  return totals;
};

const NO_IDS: ReadonlySet<string> = new Set();

/**
 * The category ids the stats graphs leave out: fixed ones while fixed costs are hidden,
 * and loans & paybacks (split costs) while those are.
 */
export const chartHiddenIds = (
  fixed: ReadonlySet<string>,
  fixedShown: boolean,
  paymentsShown: boolean,
): ReadonlySet<string> =>
  fixedShown && paymentsShown
    ? NO_IDS
    : new Set([...(fixedShown ? [] : fixed), ...(paymentsShown ? [] : [PAYMENTS_CATEGORY])]);
