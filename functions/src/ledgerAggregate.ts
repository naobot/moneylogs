/**
 * Pure monthly aggregation for financial-mode ledgers.
 *
 * Shared by the `recomputeLedgerMonth` Cloud Function (which stores the result in
 * ledgers/{id}/months/{YYYY-MM}) and the web app (which computes the viewed month live from
 * its loaded entries). Keep this file dependency-free so both builds can import it.
 */

export type Amounts = { [currency: string]: number };

/**
 * Money in. An entry with `kind: "credit"` (stored amount still positive) is a refund or
 * cashback against its category, which nets it off that category's spending, or, filed
 * under INCOME_CATEGORY, income, which is kept apart and never nets against spending.
 * Without `kind` an entry is spending, so entries from before credits need no backfill.
 */
export const CREDIT = "credit";

/**
 * The reserved category id for income. Category ids made from names are only
 * [a-z0-9-] (newCategoryId), so this can never clash with a user's own "Income".
 */
export const INCOME_CATEGORY = "__income";

export const isCredit = (e: { kind?: unknown }): boolean => e.kind === CREDIT;

export const isIncome = (e: { kind?: unknown; categoryId?: unknown }): boolean =>
  isCredit(e) && e.categoryId === INCOME_CATEGORY;

/** What an entry does to spending: its amount, or minus it for a refund. Income: 0. */
export const spendingEffect = (e: {
  amount: number;
  kind?: unknown;
  categoryId?: unknown;
}): number => (isIncome(e) ? 0 : isCredit(e) ? -e.amount : e.amount);

export type AggregatableEntry = {
  amount: number;
  kind?: string;
  currency: string;
  categoryId: string;
  authorUid: string;
  date: string; // YYYY-MM-DD
};

export type MonthAggregate = {
  entryCount: number;
  totals: Amounts;
  byCategory: { [categoryId: string]: Amounts };
  byMember: { [uid: string]: Amounts };
  byDay: { [day: string]: Amounts }; // "DD"
  /**
   * Income per currency (credits under INCOME_CATEGORY). Absent when there's none. The
   * maps above are net spending: refunds come off them, income never does, so a refund
   * can leave a category, day or total below zero.
   */
  income?: Amounts;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

const add = (bucket: Amounts, currency: string, amount: number) => {
  bucket[currency] = round2((bucket[currency] || 0) + amount);
};

/** Whether an entry counts: a positive finite amount, and well-formed keys and date. */
export const isAggregatable = (e: Partial<AggregatableEntry>): e is AggregatableEntry =>
  typeof e.amount === "number" &&
  isFinite(e.amount) &&
  e.amount > 0 &&
  typeof e.currency === "string" &&
  typeof e.categoryId === "string" &&
  typeof e.authorUid === "string" &&
  typeof e.date === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(e.date);

export const aggregateMonth = (
  entries: ReadonlyArray<Partial<AggregatableEntry>>,
): MonthAggregate => {
  const result: MonthAggregate = {
    entryCount: 0,
    totals: {},
    byCategory: {},
    byMember: {},
    byDay: {},
  };
  for (const entry of entries) {
    if (!isAggregatable(entry)) continue;
    const { currency, categoryId, authorUid, date } = entry;
    result.entryCount++;
    if (isIncome(entry)) {
      add((result.income = result.income || {}), currency, entry.amount);
      continue;
    }
    const amount = spendingEffect(entry);
    add(result.totals, currency, amount);
    add((result.byCategory[categoryId] = result.byCategory[categoryId] || {}), currency, amount);
    add((result.byMember[authorUid] = result.byMember[authorUid] || {}), currency, amount);
    const day = date.slice(8, 10);
    add((result.byDay[day] = result.byDay[day] || {}), currency, amount);
  }
  return result;
};

/** Fields whose change affects the aggregate. A note-only edit needs no recompute. */
export const aggregateFieldsChanged = (
  before: Partial<AggregatableEntry> | undefined,
  after: Partial<AggregatableEntry> | undefined,
): boolean => {
  if (!before || !after) return true;
  return (
    before.amount !== after.amount ||
    isCredit(before) !== isCredit(after) ||
    before.currency !== after.currency ||
    before.categoryId !== after.categoryId ||
    before.authorUid !== after.authorUid ||
    before.date !== after.date
  );
};

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/** The month documents an entry write touches (an edit can move an entry between months). */
export const affectedMonths = (
  before: { month?: unknown } | undefined,
  after: { month?: unknown } | undefined,
): string[] => {
  const months = new Set<string>();
  for (const m of [before?.month, after?.month]) {
    if (typeof m === "string" && MONTH_RE.test(m)) months.add(m);
  }
  return [...months];
};
