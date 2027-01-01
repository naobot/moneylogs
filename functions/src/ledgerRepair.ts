/**
 * Pure checks for repairing stored ledger summaries (functions/scripts/repair-credit-months.ts).
 *
 * months/ and rollups/ docs are derived from entries, so a bug, or code from before money in
 * (`kind: "credit"`), can leave them wrong after the entries are fine: an old build counts
 * every refund and income as spending. Reverting rules doesn't touch what's stored; these
 * say what the summary should be and whether the stored one has drifted from it.
 */
import { AggregatableEntry, aggregateMonth, Amounts, MonthAggregate } from "./ledgerAggregate";
import { mergeRollups, RollupDoc } from "./ledgerRollup";
import { monthSplitNet, SplitLog, SplitNet } from "./splitPlan";

/**
 * The month summary recomputeMonth writes: own entries, plus any roll-ups into it. With
 * the log, split expenses count by its members' shares exactly as its balances do
 * (memberEffects). A log that has set up split costs (`log.split`) also gets the month's
 * balances, `splitNet` (splitPlan.ts; roll-ups never carry any).
 */
export const freshMonth = (
  entries: ReadonlyArray<Partial<AggregatableEntry>>,
  rollups: ReadonlyArray<Partial<RollupDoc>>,
  log?: SplitLog,
): MonthAggregate & { splitNet?: SplitNet } => {
  const own = aggregateMonth(entries, { log });
  const month = rollups.length ? mergeRollups(own, rollups) : own;
  return log?.split ? { ...month, splitNet: monthSplitNet(log, entries) } : month;
};

const AMOUNT_FIELDS = ["totals", "income"] as const;
const BUCKET_FIELDS = ["byCategory", "byMember", "byDay"] as const;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Amounts with zero entries dropped and 2dp rounding, so equal sums compare equal. */
const tidy = (a: unknown): Amounts => {
  const out: Amounts = {};
  for (const [currency, n] of Object.entries((a as Amounts | undefined) ?? {})) {
    if (typeof n === "number" && isFinite(n) && round2(n) !== 0) out[currency] = round2(n);
  }
  return out;
};

const sameAmounts = (a: unknown, b: unknown): boolean => {
  const x = tidy(a);
  const y = tidy(b);
  const keys = new Set([...Object.keys(x), ...Object.keys(y)]);
  return [...keys].every((k) => x[k] === y[k]);
};

const sameBuckets = (a: unknown, b: unknown): boolean => {
  const x = (a as Record<string, Amounts> | undefined) ?? {};
  const y = (b as Record<string, Amounts> | undefined) ?? {};
  const keys = new Set([...Object.keys(x), ...Object.keys(y)]);
  return [...keys].every((k) => sameAmounts(x[k], y[k]));
};

/**
 * Which money fields of a stored summary differ from a fresh one (empty: it's right).
 * Ignores bookkeeping (computedAt, month, names, countByDay). A missing stored doc
 * differs from any fresh one with entries or roll-ups.
 */
export const summaryDrift = (
  stored: Partial<MonthAggregate> | undefined,
  fresh: MonthAggregate,
): string[] => {
  if (!stored) {
    // A parent month can hold only roll-ups: entryCount counts its own entries alone.
    const rolledUp = (fresh as { rolledUp?: object }).rolledUp ?? {};
    return fresh.entryCount > 0 || Object.keys(rolledUp).length > 0 ? ["missing"] : [];
  }
  const drift: string[] = [];
  if ((stored.entryCount ?? 0) !== fresh.entryCount) drift.push("entryCount");
  for (const f of AMOUNT_FIELDS) if (!sameAmounts(stored[f], fresh[f])) drift.push(f);
  for (const f of BUCKET_FIELDS) if (!sameBuckets(stored[f], fresh[f])) drift.push(f);
  return drift;
};
