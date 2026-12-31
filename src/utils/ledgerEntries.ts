import dayjs from "@/utils/configuredDayjs";
import { Currency } from "@/types/user";
import {
  CurrencyAmounts,
  EntryKind,
  EntrySplit,
  LedgerEntry,
  LedgerEntryInput,
} from "@/types/ledger";
import { spendingEffect } from "../../functions/src/ledgerAggregate";
import type { SplitLog } from "../../functions/src/splitPlan";
import { orderCurrencies } from "@/utils/currency";
import { INCOME_CATEGORY, monthKeyOf } from "@/utils/ledger";
import { formatDate } from "@/utils/dateFormat";

type Timestamped = { createdAt?: { toMillis?: () => number } | null };
type Ranked = Timestamped & { position?: number };

// Pending server timestamps (a just-written entry) count as "now" so they sort first.
const createdMillis = (e: Timestamped) => e.createdAt?.toMillis?.() ?? Number.POSITIVE_INFINITY;

/**
 * Where an entry sits within its day, higher first: the `position` it was dragged to, or
 * else when it was added. Positions live on the same scale as creation times, so an entry
 * added after a reorder still lands on top.
 */
export const entryRank = (e: Ranked) => e.position ?? createdMillis(e);

/** Newest day first; within a day, by rank (most recently added first). Does not mutate. */
export const sortEntries = <T extends Pick<LedgerEntry, "date" | "id"> & Ranked>(
  entries: ReadonlyArray<T>,
): T[] =>
  [...entries].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    const byRank = entryRank(b) - entryRank(a);
    // Infinity - Infinity is NaN: two pending entries, or a rare tie, fall back to the id.
    return byRank || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  });

/**
 * The position for an entry dropped between two others in a day's list (sorted by
 * entryRank, highest first): halfway between their ranks, a step past the one there is
 * at either end, or undefined when it has no neighbours. Only the moved entry is written,
 * so in a shared log you can place your entry among anyone's without touching theirs.
 */
export const positionBetween = (
  above: Ranked | undefined,
  below: Ranked | undefined,
): number | undefined => {
  // A pending entry's rank is Infinity: it was added just now.
  const rank = (e: Ranked) => {
    const r = entryRank(e);
    return Number.isFinite(r) ? r : Date.now();
  };
  if (above && below) return (rank(above) + rank(below)) / 2;
  if (below) return rank(below) + 1;
  if (above) return rank(above) - 1;
  return undefined;
};

/** The rank an entry would be given now: a pending entry's (Infinity) is "just now". */
const finiteRank = (e: Ranked) => {
  const r = entryRank(e);
  return Number.isFinite(r) ? r : Date.now();
};

/**
 * The writes that put a dragged entry at index `to` of `order` (the day's entries, highest
 * rank first, already rearranged as dropped). Usually that's the moved entry alone, at
 * positionBetween its neighbours. When there's no number strictly between them (entries a
 * CSV import or a scheduled payment wrote in one batch share a createdAt, and repeated
 * drops into one gap run out of float precision) it re-spaces the moved entry together
 * with the user's own entries next to it, evenly between the nearest entries they can't
 * write. Returns null when even that has no room (dropped between two of someone else's
 * entries that tie), so the drop is refused instead of landing somewhere else.
 */
export const planMove = <T extends Ranked & { id: string }>(
  order: ReadonlyArray<T>,
  to: number,
  canWrite: (entry: T) => boolean,
): Map<string, number> | null => {
  const moved = order[to];
  if (!moved) return null;
  const above = order[to - 1];
  const below = order[to + 1];
  const single = positionBetween(above, below);
  if (single === undefined) return null;
  const fits = (!above || finiteRank(above) > single) && (!below || single > finiteRank(below));
  if (fits) return new Map([[moved.id, single]]);

  // Widen to the run of the user's own entries around the drop.
  let first = to;
  while (first > 0 && canWrite(order[first - 1]!)) first--;
  let last = to;
  while (last < order.length - 1 && canWrite(order[last + 1]!)) last++;
  const run = order.slice(first, last + 1);
  const hi = first > 0 ? finiteRank(order[first - 1]!) : undefined;
  const lo = last < order.length - 1 ? finiteRank(order[last + 1]!) : undefined;

  let positions: number[];
  if (hi !== undefined && lo !== undefined) {
    const step = (hi - lo) / (run.length + 1);
    positions = run.map((_, i) => hi - step * (i + 1));
  } else if (hi !== undefined) {
    positions = run.map((_, i) => hi - (i + 1));
  } else if (lo !== undefined) {
    positions = run.map((_, i) => lo + (run.length - i));
  } else {
    // The whole day is the user's: keep it where its newest entry already sits.
    const top = Math.max(...run.map(finiteRank));
    positions = run.map((_, i) => top - i);
  }

  const bounded = [hi ?? Infinity, ...positions, lo ?? -Infinity];
  for (let i = 1; i < bounded.length; i++) {
    if (!(bounded[i - 1]! > bounded[i]!)) return null;
  }
  return new Map(run.map((e, i) => [e.id, positions[i]!]));
};

/** Sum amounts per currency. Floating-point noise is rounded to 2dp. */
export const sumByCurrency = (
  entries: ReadonlyArray<Pick<LedgerEntry, "amount" | "currency">>,
): CurrencyAmounts => {
  const totals: CurrencyAmounts = {};
  for (const { amount, currency } of entries) {
    totals[currency] = Math.round(((totals[currency] ?? 0) + amount) * 100) / 100;
  }
  return totals;
};

/**
 * Net spending per currency, as the month's totals count it: refunds come off, income is
 * left out, a split expense counts its members' shares (with the log's split settings, as
 * the server counts it: spendingEffect). A day of only income has no currencies.
 */
export const netSpendingByCurrency = (
  entries: ReadonlyArray<Pick<LedgerEntry, "amount" | "currency" | "categoryId" | "kind">>,
  log?: SplitLog | null,
): CurrencyAmounts =>
  sumByCurrency(
    entries
      .map((e) => ({ currency: e.currency, amount: spendingEffect(e, log) }))
      .filter((e) => e.amount !== 0),
  );

/** "+1,200 JPY" for money in, "1,200 JPY" for spending. */
export const formatEntryAmount = (entry: Pick<LedgerEntry, "amount" | "currency" | "kind">) =>
  `${entry.kind === "credit" ? "+" : ""}${formatAmount(entry.amount, entry.currency)}`;

/** Currencies present in a totals map, in the app's standard currency order. */
export const orderedCurrencies = (totals: CurrencyAmounts): Currency[] =>
  orderCurrencies(Object.keys(totals).filter((c) => totals[c] !== undefined));

export const formatAmount = (amount: number, currency: Currency): string =>
  `${amount.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${currency}`;

/** "12,000 JPY · 45.5 CAD" */
export const formatTotals = (totals: CurrencyAmounts): string =>
  orderedCurrencies(totals)
    .map((c) => formatAmount(totals[c]!, c))
    .join(" · ");

export type EntryDay<T> = {
  date: string; // YYYY-MM-DD
  label: string; // "Sun 8 Nov"
  entries: T[];
  subtotals: CurrencyAmounts;
};

/**
 * Group entries into days (newest first), each with per-currency subtotals (counted with
 * the log's split settings, when it has any: netSpendingByCurrency).
 */
export const groupEntriesByDay = <T extends LedgerEntry>(
  entries: ReadonlyArray<T>,
  log?: SplitLog | null,
): EntryDay<T>[] => {
  const days: EntryDay<T>[] = [];
  for (const entry of sortEntries(entries)) {
    let day = days[days.length - 1];
    if (!day || day.date !== entry.date) {
      day = {
        date: entry.date,
        label: formatDate(dayjs(entry.date), { year: false }),
        entries: [],
        subtotals: {},
      };
      days.push(day);
    }
    day.entries.push(entry);
  }
  for (const day of days) day.subtotals = netSpendingByCurrency(day.entries, log);
  return days;
};

/**
 * Default date for a new entry while viewing `month`: today if it's the current month,
 * otherwise the last day of a past month or the first day of a future one.
 */
export const defaultEntryDate = (month: string, today: string): string => {
  const todayMonth = monthKeyOf(today);
  if (month === todayMonth) return today;
  const first = dayjs(`${month}-01`);
  return month < todayMonth
    ? first.endOf("month").format("YYYY-MM-DD")
    : first.format("YYYY-MM-DD");
};

/** Parse a user-typed amount ("1,200", " 3.5 ") into a number, or NaN. */
export const parseAmount = (raw: string): number => {
  const cleaned = raw.replace(/[,\s]/g, "");
  if (!/^\d*\.?\d+$|^\d+\.$/.test(cleaned)) return NaN;
  return Number(cleaned);
};

/** Raw string values from the entry form. */
export type EntryFormValues = {
  /** "spend" in the form; stored as no `kind` at all. */
  kind: "spend" | EntryKind;
  amount: string;
  currency: Currency;
  categoryId: string;
  date: string;
  note: string;
  /** Split costs: picked in the split sheet; null or absent, the log's default. */
  split?: EntrySplit | null;
  /** Split costs: a person without an account who paid; absent, you did. */
  paidBy?: string;
  /** "Don't count in my budget" (LedgerEntry.oneOff). */
  oneOff?: boolean;
};

/** Convert form strings to an entry input; the amount is NaN when it doesn't parse. */
export const toEntryInput = (values: EntryFormValues): LedgerEntryInput => ({
  amount: parseAmount(values.amount),
  currency: values.currency,
  categoryId: values.categoryId,
  date: values.date,
  note: values.note.trim() || undefined,
  ...(values.kind === "credit" ? { kind: "credit" as const } : {}),
  // Income is never split, and only spending can be paid by someone else.
  ...(values.split && values.categoryId !== INCOME_CATEGORY ? { split: values.split } : {}),
  ...(values.paidBy && values.kind !== "credit" ? { paidBy: values.paidBy } : {}),
  // Income is never in a budget to begin with.
  ...(values.oneOff && values.categoryId !== INCOME_CATEGORY ? { oneOff: true } : {}),
});

/** What sets an entry apart from everyday spending, as its badge says (EntryBadge). */
export type EntryBadgeKind = "oneOff" | "fixed" | "scheduled";

/** The badge an entry wears, if any: a one-off or a scheduled one over a plain fixed cost. */
export const entryBadgeKind = ({
  oneOff,
  scheduled,
  fixed,
}: {
  oneOff?: boolean;
  scheduled?: boolean;
  fixed?: boolean;
}): EntryBadgeKind | null => (oneOff ? "oneOff" : scheduled ? "scheduled" : fixed ? "fixed" : null);
