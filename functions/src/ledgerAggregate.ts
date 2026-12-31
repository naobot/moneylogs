/**
 * Pure monthly aggregation for financial-mode ledgers.
 *
 * Shared by the `recomputeLedgerMonth` Cloud Function (which stores the result in
 * ledgers/{id}/months/{YYYY-MM}) and the web app (which computes the viewed month live from
 * its loaded entries). Keep it free of dependencies beyond its pure siblings (entryKinds,
 * splitPlan) so both builds can import it.
 */

export * from "./entryKinds";

import {
  isAggregatable,
  isCredit,
  isIncome,
  isOneOff,
  isPayment,
  isPlaceholder,
  ONE_OFF_LINE,
  PAYMENTS_CATEGORY,
  SUBLOG_FIXED_LINE,
} from "./entryKinds";
import type { AggregatableEntry, Amounts } from "./entryKinds";
import {
  defaultParts,
  entryShares,
  inSplitScope,
  payerOf,
  type SplitEntry,
  type SplitLog,
  storedParts,
} from "./splitPlan";

type EffectEntry = {
  amount: number;
  kind?: unknown;
  categoryId?: unknown;
  authorUid?: unknown;
  paidBy?: unknown;
  from?: unknown;
  to?: unknown;
  currency?: unknown;
  date?: unknown;
  split?: unknown;
};

/**
 * The proportions an expense or refund is shared in, if it's split. Given the log, exactly
 * as its balances count it (entryNet): in scope only, the default while splitting is on.
 * Without it (a reader that has only entries), the split the entry was stamped with.
 */
const partsOf = (e: SplitEntry, log: SplitLog | null | undefined) => {
  if (!log) return storedParts(e);
  if (!inSplitScope(log.split, e)) return null;
  return storedParts(e) ?? (log.split?.on === true ? defaultParts(log, e) : null);
};

/**
 * Each member's spending in an entry: + for what they spent, − for a refund (split costs,
 * Dec 2026: "your share, whoever paid"). A split expense is each member's share of it,
 * whoever paid; a share of someone without an account (a placeholder) is nobody's. Not
 * split, it's all its payer's: the author's, or nobody's when a placeholder paid.
 * Payments (paybacks, loans) are never spending: they only move balances. Income is
 * nobody's spending either.
 */
export const memberEffects = (e: EffectEntry, log?: SplitLog | null): Array<[string, number]> => {
  if (isIncome(e) || isPayment(e)) return [];
  const entry = e as SplitEntry;
  const sign = isCredit(e) ? -1 : 1;
  const parts = partsOf(entry, log);
  if (parts) {
    // In whole cents once, as entryNet does, so shares add up to what the balances use.
    const amount = Math.round(Math.abs(e.amount) * 100) / 100;
    return Object.entries(entryShares(amount, parts, e.currency))
      .filter(([id, n]) => n !== 0 && !isPlaceholder(id))
      .map(([id, n]): [string, number] => [id, sign * n]);
  }
  const payer = payerOf(entry);
  if (isPlaceholder(payer)) return [];
  return [[payer, sign * e.amount]];
};

/**
 * What an entry does to the log's spending: its members' shares together. An expense
 * shared only among members: its amount (minus it for a refund). Less any share of
 * someone without an account. Income and payments: 0.
 */
export const spendingEffect = (e: EffectEntry, log?: SplitLog | null): number =>
  memberEffects(e, log).reduce((sum, [, n]) => sum + n, 0);

/** One member's spending in an entry: their share of it (memberEffects), else 0. */
export const spendingOf = (e: EffectEntry, uid: string, log?: SplitLog | null): number =>
  memberEffects(e, log).reduce((sum, [id, n]) => (id === uid ? sum + n : sum), 0);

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
   * Legacy: months summarised before Dec 2026's "your share" split costs counted payments
   * as spending and kept them per day here. No longer written; withoutPayments still reads
   * it from months that haven't been rebuilt.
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

/** What aggregateMonth needs besides the entries. */
export type AggregateOptions = {
  /**
   * The log's split settings and members (splitLogOf), so shares are counted exactly as
   * its balances are. Left out, each entry's stored split is used (memberEffects).
   */
  log?: SplitLog | null;
  /** Only these members' spending counts (a sublog's roll-up: its parent's members). */
  members?: ReadonlySet<string>;
};

export const aggregateMonth = (
  entries: ReadonlyArray<Partial<AggregatableEntry>>,
  { log, members }: AggregateOptions = {},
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
    const effects = memberEffects(entry, log).filter(([uid]) => !members || members.has(uid));
    let amount = 0;
    for (const [uid, n] of effects) {
      add((result.byMember[uid] = result.byMember[uid] || {}), currency, n);
      amount += n;
    }
    amount = round2(amount);
    // A payment, or a cost shared only with people without an account, is nobody's
    // spending: leave no zero lines.
    if (amount === 0) continue;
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
 * A month without its loans and paybacks. Months summarised before Dec 2026's "your
 * share" split costs counted payments as spending (under PAYMENTS_CATEGORY, with
 * paymentsByDay); the buddy and luck still take them out of any such month that hasn't
 * been rebuilt (rebuild-split-months.ts). A month summarised since has none: no-op.
 * byMember is left alone (only stats read it).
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
