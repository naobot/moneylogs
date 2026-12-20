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

/**
 * A payment between two people (split costs, functions/src/splitPlan.ts): a payback, or a
 * loan. Filed under PAYMENTS_CATEGORY with `from` and `to`, each a member's uid or a
 * placeholder person's id. Money that leaves a member's hands is their spending, and money
 * that comes back nets off it like a refund, so a payback between two members moves
 * spending from one to the other and leaves the log's total as it was.
 */
export const PAYMENT = "payment";

/** The reserved category for payments ("loans & paybacks"). Only payments use it. */
export const PAYMENTS_CATEGORY = "__payments";

export const isPayment = (e: { kind?: unknown }): boolean => e.kind === PAYMENT;

/**
 * A person without a moneylogs account, added to a log by name (Ledger.people). Their ids
 * start "p-"; Firebase uids never hold a "-". They have no money in the app: nothing
 * they pay or receive is anyone's spending.
 */
export const isPlaceholder = (id: unknown): boolean =>
  typeof id === "string" && id.startsWith("p-");

/**
 * A one-off ("don't count in my budget"): an exceptional purchase its author keeps out of
 * their spending habits. Treated like a fixed cost that was never expected: it still
 * counts in the totals, every category's spending and the stats, but budgets set it apart
 * from its category at exactly what it cost (budgetLines), and the buddy, luck and pace
 * leave it out as they do fixed costs. Spending and refunds only: income and payments
 * are never one-offs.
 */
export const isOneOff = (e: { oneOff?: unknown; kind?: unknown; categoryId?: unknown }): boolean =>
  e.oneOff === true && !isIncome(e) && !isPayment(e);

/**
 * The line one-offs are filed under in a month's byDayCategory and in budgets. Category
 * ids made from names are only [a-z0-9-] (newCategoryId), so it can never clash.
 */
export const ONE_OFF_LINE = "__oneoff";

/**
 * The line a sublog's fixed costs (spending in the sublog's own fixed categories) are filed
 * under in its parent's byDayCategory, apart from the sublog's linked line: the parent
 * can't tell which of the sublog's categories are fixed, so the roll-up says so
 * (rollupFor). Never a category id, like ONE_OFF_LINE.
 */
export const SUBLOG_FIXED_LINE = "__fixed";

type EffectEntry = {
  amount: number;
  kind?: unknown;
  categoryId?: unknown;
  authorUid?: unknown;
  paidBy?: unknown;
  from?: unknown;
  to?: unknown;
};

/**
 * Each member's cash effect of an entry: + for money that left their hands, − for money
 * back. Spending is the author's, unless a placeholder paid for it (`paidBy`): then
 * nothing has left anyone's hands yet. A refund is − for its author; income is nobody's.
 * A payment is + for `from` and − for `to`, each only when they're a member.
 */
export const memberEffects = (e: EffectEntry): Array<[string, number]> => {
  if (isIncome(e)) return [];
  if (isPayment(e)) {
    const out: Array<[string, number]> = [];
    if (typeof e.from === "string" && !isPlaceholder(e.from)) out.push([e.from, e.amount]);
    if (typeof e.to === "string" && !isPlaceholder(e.to)) out.push([e.to, -e.amount]);
    return out;
  }
  const author = typeof e.authorUid === "string" ? e.authorUid : "";
  if (isCredit(e)) return [[author, -e.amount]];
  if (isPlaceholder(e.paidBy)) return [];
  return [[author, e.amount]];
};

/**
 * What an entry does to the log's spending: its amount, or minus it for a refund. Income:
 * 0. Paid by a placeholder: 0. A payment: its members' effects together (0 between two
 * members, the amount for a loan to a placeholder, minus it for their payback).
 */
export const spendingEffect = (e: EffectEntry): number =>
  memberEffects(e).reduce((sum, [, n]) => sum + n, 0);

export type AggregatableEntry = {
  amount: number;
  kind?: string;
  currency: string;
  categoryId: string;
  authorUid: string;
  date: string; // YYYY-MM-DD
  /** A placeholder person who paid for it (split costs). */
  paidBy?: string;
  /** A payment's two sides (kind "payment"). */
  from?: string;
  to?: string;
  /** Kept out of budgets and habits (isOneOff). */
  oneOff?: boolean;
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
  /**
   * Payments per day ("DD"), already inside byDay and totals (and byCategory under
   * PAYMENTS_CATEGORY). Absent when there are none. Lets the buddy and luck leave loans
   * and paybacks out (withoutPayments).
   */
  paymentsByDay?: { [day: string]: Amounts };
  /**
   * Spending per day ("DD") and category: byDay split by category, roll-ups under their
   * sublog's line. Absent when nothing was spent. Lets the buddy leave fixed costs out
   * of its day-level signals (withoutFixedCosts) without storing which categories are
   * fixed, which a log can change at any time. Months summarised before Dec 2026 lack it
   * (hasDayCategories). One-offs are under ONE_OFF_LINE here, not their category.
   */
  byDayCategory?: { [day: string]: { [categoryId: string]: Amounts } };
  /**
   * One-offs (isOneOff) per category, already inside byCategory, byDay and totals.
   * Absent when there are none. Budgets take them out of their categories
   * (everydayByCategory) and set them apart on a line of their own.
   */
  oneOffByCategory?: { [categoryId: string]: Amounts };
  /**
   * A parent's only: what each linked line's sublog spent in the sublog's own fixed
   * categories (one-offs not included), already inside byCategory, byDay and totals, and
   * under SUBLOG_FIXED_LINE in byDayCategory. Absent when there's none. Everything that
   * leaves fixed costs out takes these out too (budgetLines, totalsLessFixed).
   */
  sublogFixedByCategory?: { [categoryId: string]: Amounts };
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
  /^\d{4}-\d{2}-\d{2}$/.test(e.date) &&
  (!isPayment(e) || (typeof e.from === "string" && typeof e.to === "string"));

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
    const { currency, categoryId, date } = entry;
    result.entryCount++;
    if (isIncome(entry)) {
      add((result.income = result.income || {}), currency, entry.amount);
      continue;
    }
    const day = date.slice(8, 10);
    for (const [uid, n] of memberEffects(entry)) {
      add((result.byMember[uid] = result.byMember[uid] || {}), currency, n);
    }
    const amount = spendingEffect(entry);
    // A payback between two members, or a cost a placeholder paid, is no spending at
    // all (yet): leave no zero lines.
    if (amount === 0) continue;
    if (isPayment(entry)) {
      const byDay = (result.paymentsByDay = result.paymentsByDay || {});
      add((byDay[day] = byDay[day] || {}), currency, amount);
    }
    add(result.totals, currency, amount);
    add((result.byCategory[categoryId] = result.byCategory[categoryId] || {}), currency, amount);
    add((result.byDay[day] = result.byDay[day] || {}), currency, amount);
    const oneOff = isOneOff(entry);
    if (oneOff) {
      const byCategory = (result.oneOffByCategory = result.oneOffByCategory || {});
      add((byCategory[categoryId] = byCategory[categoryId] || {}), currency, amount);
    }
    const line = oneOff ? ONE_OFF_LINE : categoryId;
    const dayCategories = ((result.byDayCategory = result.byDayCategory || {})[day] =
      result.byDayCategory[day] || {});
    add((dayCategories[line] = dayCategories[line] || {}), currency, amount);
  }
  return result;
};

const subtract = (from: Amounts | undefined, take: Amounts | undefined): Amounts => {
  const out: Amounts = { ...from };
  for (const [currency, n] of Object.entries(take ?? {})) {
    out[currency] = round2((out[currency] || 0) - n);
  }
  return out;
};

/**
 * A month without its loans and paybacks, for the buddy and luck: lending a friend money
 * is money out, but not a spending habit to grade. Totals, byDay and byCategory lose
 * PAYMENTS_CATEGORY; byMember is left alone (only stats read it).
 */
export const withoutPayments = <T extends Partial<MonthAggregate>>(agg: T): T => {
  const payments = agg.byCategory?.[PAYMENTS_CATEGORY];
  if (!payments) return agg;
  const byCategory = { ...agg.byCategory };
  delete byCategory[PAYMENTS_CATEGORY];
  const byDay = { ...agg.byDay };
  for (const [day, amounts] of Object.entries(agg.paymentsByDay ?? {})) {
    byDay[day] = subtract(byDay[day], amounts);
  }
  return { ...agg, totals: subtract(agg.totals, payments), byCategory, byDay };
};

/**
 * Whether a month's summary splits its days by category (byDayCategory), so fixed costs
 * can come out of its days. A month with no spending days has nothing to split. Missing
 * months count as split: there's nothing in them either.
 */
export const hasDayCategories = (agg: Partial<MonthAggregate> | null | undefined): boolean =>
  !agg || !!agg.byDayCategory || Object.keys(agg.byDay ?? {}).length === 0;

type ByCategoryLike = {
  [categoryId: string]: { [currency: string]: number | undefined } | undefined;
};

/**
 * A month's spending per category without its one-offs: what budgets measure each
 * category by. The one-offs themselves are oneOffsIn's.
 */
export const everydayByCategory = (agg: {
  byCategory?: ByCategoryLike;
  oneOffByCategory?: ByCategoryLike;
}): { [categoryId: string]: { [currency: string]: number } } => {
  const out: { [categoryId: string]: { [currency: string]: number } } = {};
  for (const [id, amounts] of Object.entries(agg.byCategory ?? {})) {
    const row: { [currency: string]: number } = {};
    for (const [currency, n] of Object.entries(amounts ?? {})) {
      if (typeof n !== "number") continue;
      const oneOff = agg.oneOffByCategory?.[id]?.[currency];
      row[currency] = typeof oneOff === "number" ? round2(n - oneOff) : n;
    }
    out[id] = row;
  }
  return out;
};

/** What a month's one-offs came to in one currency, all categories together. */
export const oneOffsIn = (
  agg: { oneOffByCategory?: ByCategoryLike } | null | undefined,
  currency: string,
): number =>
  round2(
    Object.values(agg?.oneOffByCategory ?? {}).reduce(
      (sum, amounts) => sum + (amounts?.[currency] ?? 0),
      0,
    ),
  );

/** A month with fixed costs out of its days and totals (withoutFixedCosts). */
export type EverydayMonth<T> = T & {
  /** What fixed costs took per day ("DD"): a day with only those was still logged. */
  fixedByDay: { [day: string]: Amounts };
};

/**
 * A month without its fixed costs (rent, bills, a sublog's too: SUBLOG_FIXED_LINE) and
 * one-offs in byDay and totals, for the buddy's day-level signals (heavy and light days,
 * this month against last): paying rent isn't a spending habit, nor is a once-in-a-while
 * purchase. byCategory is left whole:
 * budgets set fixed costs aside from it (budgetSummary). Needs byDayCategory; without it
 * (hasDayCategories) days stay as they are.
 */
export const withoutFixedCosts = <T extends Partial<MonthAggregate>>(
  agg: T,
  fixedIds: ReadonlySet<string>,
): EverydayMonth<T> => {
  const fixedByDay: { [day: string]: Amounts } = {};
  if (!agg.byDayCategory) return { ...agg, fixedByDay };
  const byDay = { ...agg.byDay };
  const fixedTotal: Amounts = {};
  for (const [day, categories] of Object.entries(agg.byDayCategory)) {
    for (const [categoryId, amounts] of Object.entries(categories ?? {})) {
      const fixedLine =
        categoryId === ONE_OFF_LINE || categoryId === SUBLOG_FIXED_LINE || fixedIds.has(categoryId);
      if (!fixedLine) continue;
      for (const [currency, n] of Object.entries(amounts ?? {})) {
        add((fixedByDay[day] = fixedByDay[day] || {}), currency, n);
        add(fixedTotal, currency, n);
      }
    }
    if (fixedByDay[day]) byDay[day] = subtract(byDay[day], fixedByDay[day]);
  }
  return { ...agg, byDay, totals: subtract(agg.totals, fixedTotal), fixedByDay };
};

/** Two stored splits (split costs) say the same, whatever order their keys were written in. */
export const sameSplit = (a: unknown, b: unknown): boolean =>
  JSON.stringify(canon(a)) === JSON.stringify(canon(b));

const canon = (v: unknown): unknown =>
  v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(
        Object.keys(v as object)
          .sort()
          .map((k) => [k, canon((v as Record<string, unknown>)[k])]),
      )
    : v;

/**
 * Fields whose change affects the aggregate or the balances. A note-only edit needs no
 * recompute.
 */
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
    before.date !== after.date ||
    before.kind !== after.kind ||
    before.paidBy !== after.paidBy ||
    before.from !== after.from ||
    before.to !== after.to ||
    isOneOff(before) !== isOneOff(after) ||
    !sameSplit((before as { split?: unknown }).split, (after as { split?: unknown }).split)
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
