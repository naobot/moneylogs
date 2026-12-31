/**
 * The balances view of a log that splits costs (/l/:ledgerId/balances) and its settle
 * sheet: who owes whom, from balances/current (functions/src/split.ts). + is owed money,
 * − owes. Each currency settles on its own: there's no conversion.
 */
import type { LedgerEntry, LedgerPerson } from "@/types/ledger";
import type { Currency } from "@/types/user";
import { formatAmount } from "@/utils/ledgerEntries";
import { type Participant, openBalance, roundToUnit, settleUpPlan } from "@/utils/split";
import type { Transfer } from "../../functions/src/splitPlan";

export type { Transfer };

export type Net = Record<string, Record<string, number>>;

/** The currencies anyone still owes or is owed in, sorted. */
export const openCurrencies = (net: Net | null | undefined): string[] => {
  const found = new Set<string>();
  for (const amounts of Object.values(net ?? {})) {
    for (const [currency, n] of Object.entries(amounts ?? {})) {
      if (roundToUnit(n, currency) !== 0) found.add(currency);
    }
  }
  return [...found].sort();
};

export type Headline =
  | { kind: "square" }
  | {
      kind: "owed" | "owe";
      /** The headline amount (positive) and its currency. */
      amount: number;
      currency: string;
      /** The rest, in words: "and you owe $ 12.50". */
      rest: string[];
    };

/**
 * The top of the balances view, for you: what you're owed, or else what you owe, in its
 * largest currency (alphabetical on a tie), with the others after it in words.
 */
export const balancesHeadline = (net: Net | null | undefined, you: string): Headline => {
  const mine = Object.entries(openBalance(net ?? {}, you)).sort(
    ([a, x], [b, y]) => Math.abs(y) - Math.abs(x) || (a < b ? -1 : 1),
  );
  const owed = mine.filter(([, n]) => n > 0);
  const owe = mine.filter(([, n]) => n < 0);
  const lead = owed[0] ?? owe[0];
  if (!lead) return { kind: "square" };
  const words = (list: Array<[string, number]>, verb: string) =>
    list.map(([c, n]) => `and ${verb} ${formatAmount(Math.abs(n), c as Currency)}`);
  const rest =
    lead[1] > 0
      ? [...words(owed.slice(1), "you're owed"), ...words(owe, "you owe")]
      : words(owe.slice(1), "you owe");
  return {
    kind: lead[1] > 0 ? "owed" : "owe",
    amount: Math.abs(lead[1]),
    currency: lead[0],
    rest,
  };
};

export type BalanceRow = {
  id: string;
  /** Undefined while a member's profile loads. */
  name: string | undefined;
  you: boolean;
  /** "member" and "person" as in Participant; "former": left the log, or a removed person. */
  standing: "member" | "person" | "former";
  /** Balance per currency (0 where square). */
  amounts: Record<string, number>;
};

/** What someone who left is called when no entry of theirs gives a name. */
export const FORMER_MEMBER_NAME = "someone who left";

/**
 * Everyone in the balances table: the log's members (you first) and people, then anyone
 * else the balances still hold who isn't square (someone who left, a removed person).
 * `formerName`: a name, undefined while it loads, or null when there's none to find
 * (they never logged anything there).
 */
export const balanceRows = (
  net: Net | null | undefined,
  participants: ReadonlyArray<Participant>,
  people: ReadonlyArray<LedgerPerson>,
  formerName: (id: string) => string | null | undefined,
): BalanceRow[] => {
  const amountsOf = (id: string) => openBalance(net ?? {}, id);
  const rows: BalanceRow[] = participants.map((p) => ({
    id: p.id,
    name: p.name,
    you: p.you,
    standing: p.kind,
    amounts: amountsOf(p.id),
  }));
  const listed = new Set(rows.map((r) => r.id));
  const personName = new Map(people.map((p) => [p.id, p.name]));
  for (const id of Object.keys(net ?? {}).sort()) {
    if (listed.has(id) || !Object.keys(amountsOf(id)).length) continue;
    rows.push({
      id,
      name: personName.get(id) ?? nameOrFallback(formerName(id)),
      you: false,
      standing: "former",
      amounts: amountsOf(id),
    });
  }
  return rows;
};

const nameOrFallback = (name: string | null | undefined) =>
  name === null ? FORMER_MEMBER_NAME : name;

/**
 * "+ 6,200", "− 12.5", or "0": a balance cell, without its currency (the column has it),
 * to the currency's smallest coin.
 */
export const signedCell = (n: number | undefined, currency?: string): string => {
  const coins = n ? roundToUnit(n, currency) : 0;
  if (!coins) return "0";
  n = coins;
  const plain = Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 2 });
  return `${n > 0 ? "+" : "−"} ${plain}`;
};

/** The fewest payments that settle everyone up, those you're part of first. */
export const settleUpFor = (net: Net | null | undefined, you: string): Transfer[] =>
  [...settleUpPlan(net ?? {})].sort(
    (a, b) => Number(b.from === you || b.to === you) - Number(a.from === you || a.to === you),
  );

/** "paid me": someone paid you back (or lent you money). "I paid": you paid them. */
export type SettleDirection = "in" | "out";

/**
 * Where a settle sheet's suggested amount comes from: the settle-up plan's own payment
 * between the two of you; else, when the plan routes their debt through someone else but
 * the payer owes and the payee is owed here, as much as settles part of both; else none.
 */
export type Suggestion = { amount: number; source: "plan" | "net" | "none" };

/**
 * What to suggest for the other person paying you ("in") or you paying them ("out") in
 * `currency`. The plan's payment comes first. Failing that, a payer who owes and a payee
 * who's owed still both move toward square by up to the smaller of the two (PR #423
 * review: it suggested nothing and called the payment a loan).
 */
export const settleSuggestion = (
  plan: ReadonlyArray<Transfer>,
  net: Net | null | undefined,
  you: string,
  other: string,
  currency: string,
  direction: SettleDirection,
): Suggestion => {
  const [from, to] = direction === "in" ? [other, you] : [you, other];
  const planned = plan.find((t) => t.currency === currency && t.from === from && t.to === to);
  if (planned) return { amount: planned.amount, source: "plan" };
  const owes = -roundToUnit(net?.[from]?.[currency] ?? 0, currency);
  const owed = roundToUnit(net?.[to]?.[currency] ?? 0, currency);
  if (owes > 0 && owed > 0) return { amount: Math.min(owes, owed), source: "net" };
  return { amount: 0, source: "none" };
};

/** The line under the amount: what's owed, or what a payment would be without a debt. */
export const suggestWords = (
  suggestion: Suggestion,
  otherName: string,
  currency: string,
  direction: SettleDirection,
): string => {
  const money = formatAmount(suggestion.amount, currency as Currency);
  if (suggestion.source === "plan")
    return direction === "in"
      ? `${otherName} owes you ${money}. Less is fine: the rest stays owed.`
      : `You owe ${otherName} ${money}. Less is fine: the rest stays owed.`;
  if (suggestion.source === "net")
    return direction === "in"
      ? `${otherName} owes money here and you're owed some: up to ${money} settles part of both.`
      : `You owe money here and ${otherName} is owed some: up to ${money} settles part of both.`;
  return direction === "in"
    ? `${otherName} doesn't owe you anything in ${currency}: this counts as them lending it to you.`
    : `You don't owe ${otherName} anything in ${currency}: this counts as lending it to them.`;
};

/**
 * What a payment does to spending, in a line: nothing (split costs, Dec 2026). Each
 * person's spending is their share of what was bought; a payment only changes what's owed.
 */
export const paymentSpendingWords = (direction: SettleDirection): string =>
  direction === "in"
    ? "This isn't income or a refund: it only changes what you're owed."
    : "This isn't spending: it only changes what you owe. Your share counted when the cost was logged.";

/** A payment's two sides, from where you stand. */
export const paymentSides = (
  direction: SettleDirection,
  you: string,
  other: string,
): { from: string; to: string } =>
  direction === "in" ? { from: other, to: you } : { from: you, to: other };

/** Which way a saved payment went for you, and with whom (you're always one side). */
export const directionOf = (
  entry: Pick<LedgerEntry, "from" | "to">,
  you: string,
): { direction: SettleDirection; other: string } =>
  entry.from === you
    ? { direction: "out", other: entry.to ?? "" }
    : { direction: "in", other: entry.from ?? "" };

/** Who you can record a payment with: everyone but you, then anyone the balances still hold. */
export const settleCandidates = (rows: ReadonlyArray<BalanceRow>): BalanceRow[] =>
  rows.filter((r) => !r.you);

/** Payments newest first (by day, then when logged). */
export const newestPayments = (payments: ReadonlyArray<LedgerEntry>): LedgerEntry[] =>
  [...payments].sort(
    (a, b) =>
      (a.date < b.date ? 1 : a.date > b.date ? -1 : 0) ||
      (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0),
  );

/**
 * Leaving a log while you still owe or are owed money there: what to warn, or null when
 * you're square. You stay in its balances as someone who left, and the others can still
 * record a payment with you.
 */
export const leaveWarningWords = (net: Net | null | undefined, you: string): string | null => {
  const mine = Object.entries(openBalance(net ?? {}, you)).sort(([a], [b]) => (a < b ? -1 : 1));
  if (!mine.length) return null;
  const parts = mine.map(([c, n]) =>
    n < 0 ? `owe ${formatAmount(-n, c as Currency)}` : `are owed ${formatAmount(n, c as Currency)}`,
  );
  return `You still ${parts.join(" and ")} here. You'll stay in its balances as someone who left, and the others can still record a payment with you, but you won't see it.`;
};
