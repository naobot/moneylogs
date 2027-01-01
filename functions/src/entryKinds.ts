/**
 * What kind of entry something is, and the reserved ids and lines (financial logs).
 *
 * Split out of ledgerAggregate.ts so the split engine (splitPlan.ts) can use these and the
 * aggregate can use the engine's shares without importing each other. ledgerAggregate
 * re-exports all of it, so importers keep their paths. Keep it dependency-free.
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
 * placeholder person's id. A payment is never spending: it only moves balances (the
 * spending was each person's share of what they bought: memberEffects).
 */
export const PAYMENT = "payment";

/** The reserved category for payments ("loans & paybacks"). Only payments use it. */
export const PAYMENTS_CATEGORY = "__payments";

export const isPayment = (e: { kind?: unknown }): boolean => e.kind === PAYMENT;

/**
 * A person without a moneylogs account, added to a log by name (Ledger.people). Their ids
 * start "p-"; Firebase uids never hold a "-". They have no money in the app: their share
 * of anything is nobody's spending.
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
