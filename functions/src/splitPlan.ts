/**
 * Pure planning for split costs (Splitwise-style balances) in financial logs.
 *
 * A log turns splitting on in its settings (Ledger.split). From `since` on, every expense
 * carries the split it was logged with (entry.split: who shares it, in what proportion),
 * so changing the log's or a category's proportions only ever changes later entries.
 * Each month's summary keeps `splitNet`: per participant and currency, what they paid
 * minus their shares, plus the payments they made (from) minus those they received (to).
 * A log's balances are the sum of its months.
 *
 * A participant is a member's uid or a placeholder person's id (isPlaceholder): someone
 * without an account, added by name. Placeholders can share costs, pay for them
 * (entry.paidBy) and pay or be paid, but have no spending of their own.
 *
 * Shared by the Cloud Functions and the web app; keep it dependency-free apart from
 * ledgerAggregate.
 */
import {
  AggregatableEntry,
  Amounts,
  INCOME_CATEGORY,
  isAggregatable,
  isCredit,
  isIncome,
  isPayment,
} from "./ledgerAggregate";

/** Weights per participant. Any positive numbers; only their proportions matter. */
export type SplitParts = { [participant: string]: number };

/**
 * How an entry's split was chosen, for display only (the maths reads `parts` alone):
 * "default" from the log's or category's proportions, "mine" for nobody but the payer,
 * and "equal" / "shares" / "exact" (amounts) as picked for this entry.
 */
/**
 * How an entry's split came about. "default": the log's proportions, stamped by the
 * server. "paused": logged while splitting was off, stamped as the payer's alone so that
 * turning it back on leaves it out (PR #419 review). The rest: picked on the entry.
 */
export const SPLIT_MODES = ["default", "equal", "shares", "exact", "mine", "paused"] as const;
export type SplitMode = (typeof SPLIT_MODES)[number];

/** entries/{id}.split */
export type EntrySplit = { parts: SplitParts; mode: SplitMode };

/** ledgers/{id}.split, the log's settings. */
export type SplitSettings = {
  on?: boolean;
  /** "YYYY-MM-DD": expenses dated before it never count. */
  since?: string;
  /** The log's proportions. Absent: equal among members. */
  weights?: SplitParts;
  /** A category's own proportions, ahead of the log's. */
  byCategory?: { [categoryId: string]: SplitParts };
};

/** What resolving a default split needs to know about the log. */
export type SplitLog = {
  split?: SplitSettings | null;
  memberUids?: ReadonlyArray<string>;
  /**
   * People without an account who can still share (not removed). Given, log and category
   * proportions count only members and these: someone who left, was removed, or was never
   * in the log (the rules can't check the ids inside byCategory) is never charged for
   * what's logged after.
   */
  peopleIds?: ReadonlyArray<string>;
};

/** An entry as the split maths reads it. */
export type SplitEntry = Partial<AggregatableEntry> & { split?: unknown };

/** Balances per participant, per currency: + is owed money, − owes. */
export type SplitNet = { [participant: string]: Amounts };

/** At most this many placeholder people per log (firestore.rules). */
export const MAX_PEOPLE = 20;
export const MAX_PERSON_NAME = 40;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Positive finite weights only; anything else a stored map holds is dropped. */
/**
 * The largest weight or amount a split may give anyone: the app's own limit (the split
 * sheet and budgets stop at 1e9). The rules can't check a map's values, so anything
 * larger, which could overflow the share sums, is dropped here (PR #420 review).
 */
export const MAX_PART = 1e9;

export const cleanParts = (parts: unknown): SplitParts => {
  const out: SplitParts = {};
  if (!parts || typeof parts !== "object" || Array.isArray(parts)) return out;
  for (const [id, w] of Object.entries(parts as Record<string, unknown>)) {
    if (id && typeof w === "number" && isFinite(w) && w > 0 && w <= MAX_PART) out[id] = w;
  }
  return out;
};

const nonEmpty = (p: SplitParts): SplitParts | null => (Object.keys(p).length ? p : null);

/** Who paid for an expense: a placeholder named in `paidBy`, else its author. */
export const payerOf = (e: SplitEntry): string =>
  typeof e.paidBy === "string" && e.paidBy ? e.paidBy : (e.authorUid ?? "");

/**
 * The proportions an expense gets when nobody picks any: its category's, else the log's,
 * else equal among the members. A solo log's default is the payer alone ("just mine"):
 * in a personal log most things are nobody else's, and a split is picked per entry. The
 * exception is a cost someone without an account paid: half theirs, half the logger's.
 */
export const defaultParts = (log: SplitLog, entry: SplitEntry): SplitParts => {
  const settings = log.split ?? {};
  const category =
    typeof entry.categoryId === "string" ? settings.byCategory?.[entry.categoryId] : undefined;
  const members = (log.memberUids ?? []).filter((u) => typeof u === "string" && u);
  const current = log.peopleIds ? new Set([...members, ...log.peopleIds]) : null;
  const sharing = (parts: unknown) => {
    const cleaned = cleanParts(parts);
    if (!current) return nonEmpty(cleaned);
    return nonEmpty(Object.fromEntries(Object.entries(cleaned).filter(([id]) => current.has(id))));
  };
  const chosen = sharing(category) ?? sharing(settings.weights);
  if (chosen) return chosen;
  if (members.length > 1) return Object.fromEntries(members.map((u) => [u, 1]));
  // A solo log: something a person without an account paid for is shared with them, half
  // each (they're owed the logger's half); anything else is the logger's alone.
  const payer = payerOf(entry);
  const author = typeof entry.authorUid === "string" ? entry.authorUid : "";
  if (payer !== author && author) return { [author]: 1, [payer]: 1 };
  return { [payer]: 1 };
};

/**
 * Whether an entry could need a default split, judging by the entry alone (an expense or
 * refund without a usable one): only those cost a read of the ledger to find out.
 */
export const mayNeedStamp = (e: SplitEntry): boolean =>
  isAggregatable(e) && !isIncome(e) && !isPayment(e) && storedParts(e) === null;

/**
 * The split an expense is stamped with when it's logged without one picked: the log's
 * default while splitting is on, or, while it's paused, the payer's alone (it charges
 * nobody, and stays out when splitting is turned back on).
 */
export const resolveSplit = (log: SplitLog, entry: SplitEntry): EntrySplit =>
  log.split?.on === true
    ? { parts: defaultParts(log, entry), mode: "default" }
    : { parts: { [payerOf(entry)]: 1 }, mode: "paused" };

/**
 * Whether an expense (or refund) falls under the log's splitting: splitting has been set
 * up, the entry is on or after `since`, and it isn't income or a payment. Payments always
 * count toward balances (see entryNet); they aren't split.
 */
export const inSplitScope = (settings: SplitSettings | null | undefined, e: SplitEntry): boolean =>
  !!settings &&
  typeof settings.since === "string" &&
  DATE_RE.test(settings.since) &&
  typeof e.date === "string" &&
  e.date >= settings.since &&
  !isIncome(e) &&
  !isPayment(e) &&
  e.categoryId !== INCOME_CATEGORY;

/** A stored split, if it's usable: a map of positive weights. */
export const storedParts = (e: SplitEntry): SplitParts | null => {
  const split = e.split as { parts?: unknown } | undefined;
  return split && typeof split === "object" ? nonEmpty(cleanParts(split.parts)) : null;
};

/**
 * An expense in a log with splitting set up (on or paused), dated from "split from", that
 * was logged without a split (an older client, an import, a scheduled payment): the
 * server stamps one on it (resolveSplit), so later changes to the proportions, or to
 * whether splitting is on, leave it alone.
 */
export const needsStamp = (log: SplitLog, e: SplitEntry): boolean =>
  !!log.split && isAggregatable(e) && inSplitScope(log.split, e) && !storedParts(e);

/** The split to stamp on a new entry the server writes (an import), if it needs one. */
export const splitStamp = (log: SplitLog, e: SplitEntry): { split?: EntrySplit } =>
  needsStamp(log, e) ? { split: resolveSplit(log, e) } : {};

/** The split settings and members a ledger doc holds, for the functions above. */
export const splitLogOf = (
  ledger: { split?: unknown; memberUids?: unknown; people?: unknown } | undefined,
): SplitLog => ({
  split: ledger?.split && typeof ledger.split === "object" ? (ledger.split as SplitSettings) : null,
  memberUids: Array.isArray(ledger?.memberUids)
    ? (ledger.memberUids as unknown[]).filter((u): u is string => typeof u === "string")
    : [],
  peopleIds: Array.isArray(ledger?.people)
    ? (ledger.people as Array<{ id?: unknown; removed?: unknown }>)
        .filter((p) => p && typeof p.id === "string" && p.removed !== true)
        .map((p) => p.id as string)
    : [],
});

/**
 * ISO 4217 currencies with no minor unit (exponent 0): their smallest coin is 1, so a
 * split never gives anyone a fraction of a yen or won (PR #423 review). Currencies with
 * three decimals (BHD, KWD, …) stay at cents, as amounts everywhere else in the app do.
 */
export const ZERO_DECIMAL_CURRENCIES: ReadonlySet<string> = new Set([
  "BIF",
  "CLP",
  "DJF",
  "GNF",
  "ISK",
  "JPY",
  "KMF",
  "KRW",
  "PYG",
  "RWF",
  "UGX",
  "UYI",
  "VND",
  "VUV",
  "XAF",
  "XOF",
  "XPF",
]);

/** How many cents make the currency's smallest real coin: 100 for JPY, else 1. */
export const currencyUnitCents = (currency: unknown): number =>
  typeof currency === "string" && ZERO_DECIMAL_CURRENCIES.has(currency) ? 100 : 1;

/** An amount to the nearest real coin of its currency (cents, or whole yen). */
export const roundToUnit = (n: number, currency: unknown): number => {
  const unit = currencyUnitCents(currency);
  return (Math.round((n * 100) / unit) * unit) / 100;
};

/**
 * An amount shared out by weight, in the currency's smallest coin (cents, or whole yen
 * for a currency without a minor unit): each share rounds down, then the leftover coins
 * go to the largest remainders (ties to the lowest id). An amount that isn't a whole
 * number of coins (a typed ¥100.50) gives its odd cents to the first of those, so the
 * shares always add up to the amount exactly.
 */
export const entryShares = (amount: number, given: SplitParts, currency?: unknown): SplitParts => {
  const parts = cleanParts(given);
  const ids = Object.keys(parts).sort();
  const total = ids.reduce((sum, id) => sum + parts[id], 0);
  if (!ids.length || total <= 0) return {};
  const unit = currencyUnitCents(currency);
  const cents = Math.round(amount * 100);
  const coins = Math.floor(cents / unit);
  const raw = ids.map((id) => ({ id, exact: (coins * parts[id]) / total }));
  const floors = raw.map((r) => ({ ...r, coins: Math.floor(r.exact + 1e-9) }));
  let left = coins - floors.reduce((sum, r) => sum + r.coins, 0);
  const order = [...floors].sort(
    (a, b) => b.exact - b.coins - (a.exact - a.coins) || (a.id < b.id ? -1 : 1),
  );
  for (const r of order) {
    if (left <= 0) break;
    r.coins += 1;
    left -= 1;
  }
  const shares = new Map(floors.map((r) => [r.id, r.coins * unit]));
  const odd = cents - coins * unit;
  if (odd) shares.set(order[0].id, shares.get(order[0].id)! + odd);
  return Object.fromEntries(ids.map((id) => [id, shares.get(id)! / 100]));
};

/**
 * What one entry does to the balances, per participant (+ owed, − owes), in its currency.
 * - An expense in scope: its payer is owed the amount, and each sharer owes their share
 *   (the payer's own share nets off). A refund reverses that.
 * - A payment: `from` is owed it, `to` owes it (a payback cancels a debt; a loan makes one).
 * - Anything else (income, out of scope, malformed): nothing.
 * An expense in scope without a usable stored split takes the default only while
 * splitting is on; once it's off, only what was stamped still counts.
 */
export const entryNet = (log: SplitLog, e: SplitEntry): SplitParts => {
  if (!isAggregatable(e)) return {};
  const out: SplitParts = {};
  const add = (id: string, n: number) => {
    if (id && n) out[id] = round2((out[id] ?? 0) + n);
  };
  // The amount in whole cents, once, so every side moves by exactly the same cents: a
  // half cent rounded separately for + and − would leave balances that don't add up to
  // zero (PR #418 review).
  const amount = Math.round(Math.abs(e.amount) * 100) / 100;
  if (isPayment(e)) {
    if (e.from === e.to) return {};
    add(e.from as string, amount);
    add(e.to as string, -amount);
    return out;
  }
  if (!inSplitScope(log.split, e)) return {};
  const parts = storedParts(e) ?? (log.split?.on === true ? defaultParts(log, e) : null);
  if (!parts) return {};
  const sign = isCredit(e) ? -1 : 1;
  add(payerOf(e), sign * amount);
  for (const [id, share] of Object.entries(entryShares(amount, parts, e.currency)))
    add(id, -sign * share);
  return Object.fromEntries(Object.entries(out).filter(([, n]) => n !== 0));
};

const addInto = (net: SplitNet, id: string, currency: string, n: number) => {
  const bucket = (net[id] = net[id] ?? {});
  bucket[currency] = round2((bucket[currency] ?? 0) + n);
};

/**
 * Drop zero balances, and anyone left with none. `coins`: also drop what's less than
 * half the currency's smallest coin (a fraction of a yen left by splits stored before
 * they were shared out in whole yen), so a log's balances call that square.
 */
const tidy = (net: SplitNet, coins = false): SplitNet => {
  const out: SplitNet = {};
  for (const [id, amounts] of Object.entries(net)) {
    const kept = Object.entries(amounts).filter(
      ([currency, n]) => round2(n) !== 0 && (!coins || roundToUnit(n, currency) !== 0),
    );
    if (kept.length) out[id] = Object.fromEntries(kept);
  }
  return out;
};

/** A month's splitNet (stored on months/{YYYY-MM}). */
export const monthSplitNet = (log: SplitLog, entries: ReadonlyArray<SplitEntry>): SplitNet => {
  const net: SplitNet = {};
  for (const e of entries) {
    for (const [id, n] of Object.entries(entryNet(log, e))) addInto(net, id, e.currency!, n);
  }
  return tidy(net);
};

/** A log's balances: the sum of its months' splitNet. */
export const sumSplitNets = (nets: ReadonlyArray<SplitNet | undefined | null>): SplitNet => {
  const total: SplitNet = {};
  for (const net of nets) {
    for (const [id, amounts] of Object.entries(net ?? {})) {
      for (const [currency, n] of Object.entries(amounts ?? {})) {
        if (typeof n === "number" && isFinite(n)) addInto(total, id, currency, n);
      }
    }
  }
  return tidy(total, true);
};

export type Transfer = { currency: string; from: string; to: string; amount: number };

type Owing = { id: string; cents: number };

/** Debts paid off largest first: the one who owes most pays the one owed most. */
const settleGreedily = (currency: string, group: Owing[], transfers: Transfer[]) => {
  const people = group.map((p) => ({ ...p }));
  const order = (a: Owing, b: Owing) => b.cents - a.cents || (a.id < b.id ? -1 : 1);
  for (;;) {
    const creditor = people.filter((p) => p.cents > 0).sort(order)[0];
    const debtor = people
      .filter((p) => p.cents < 0)
      .sort((a, b) => a.cents - b.cents || (a.id < b.id ? -1 : 1))[0];
    if (!creditor || !debtor) return;
    const cents = Math.min(creditor.cents, -debtor.cents);
    transfers.push({ currency, from: debtor.id, to: creditor.id, amount: cents / 100 });
    creditor.cents -= cents;
    debtor.cents += cents;
  }
};

/** Up to this many people with something owing (in one currency) get the exact minimum. */
export const EXACT_SETTLE_LIMIT = 15;

/**
 * Split people into as many groups as possible that each add up to zero (bitmask DP over
 * who's in so far: 2^n states, so only for small n). Each group of k then settles in at
 * most k - 1 payments, which is the fewest possible overall: n minus the number of groups.
 * The last group takes any rounding leftover. Ties go to the earliest id, so every
 * device draws the same plan.
 */
const zeroSumGroups = (people: Owing[]): Owing[][] => {
  const n = people.length;
  const full = (1 << n) - 1;
  const sum = new Float64Array(1 << n); // cents: past 32 bits for big yen or won balances
  const groups = new Int32Array(1 << n);
  const last = new Int32Array(1 << n).fill(-1);
  for (let mask = 1; mask <= full; mask++) {
    const low = Math.clz32(1) - Math.clz32(mask & -mask);
    sum[mask] = sum[mask & (mask - 1)] + people[low].cents;
    let best = -1;
    for (let i = 0; i < n; i++) {
      if (!(mask & (1 << i))) continue;
      const g = groups[mask ^ (1 << i)];
      if (g > best) {
        best = g;
        last[mask] = i;
      }
    }
    groups[mask] = best + (sum[mask] === 0 ? 1 : 0);
  }
  // Walk back from everyone, dropping one person at a time; a group closes wherever
  // what's left adds up to zero.
  const result: Owing[][] = [];
  let current: Owing[] = [];
  for (let mask = full; mask;) {
    const i = last[mask];
    current.push(people[i]);
    mask ^= 1 << i;
    if (sum[mask] === 0) {
      result.push(current);
      current = [];
    }
  }
  if (current.length) result.push(current);
  return result.reverse();
};

/**
 * The payments that settle everyone up, per currency (none is converted). With up to
 * EXACT_SETTLE_LIMIT people owing or owed in a currency, it's the fewest possible: people
 * are split into as many groups as possible that settle among themselves, each settled
 * largest debt first. With more (rare: it takes a big log), it's largest debt first
 * throughout, after pairing anyone who owes exactly what someone else is owed; that may
 * take a payment or two more than the minimum. The same plan on every device.
 */
export const settleUpPlan = (net: SplitNet): Transfer[] => {
  const currencies = new Set<string>();
  for (const amounts of Object.values(net)) Object.keys(amounts).forEach((c) => currencies.add(c));
  const transfers: Transfer[] = [];
  for (const currency of [...currencies].sort()) {
    const people = Object.entries(net)
      // In whole coins of the currency, so nobody is asked to pay a fraction of a yen.
      .map(([id, amounts]) => ({
        id,
        cents: Math.round(roundToUnit(amounts[currency] ?? 0, currency) * 100),
      }))
      .filter((p) => p.cents !== 0)
      .sort((a, b) => (a.id < b.id ? -1 : 1));
    if (people.length <= EXACT_SETTLE_LIMIT) {
      for (const group of zeroSumGroups(people)) settleGreedily(currency, group, transfers);
      continue;
    }
    // Too many for the exact search: settle exact matches first, then the rest greedily.
    const rest = people.map((p) => ({ ...p }));
    for (const debtor of rest) {
      if (debtor.cents >= 0) continue;
      const creditor = rest.find((p) => p.cents === -debtor.cents);
      if (!creditor) continue;
      transfers.push({ currency, from: debtor.id, to: creditor.id, amount: creditor.cents / 100 });
      creditor.cents = 0;
      debtor.cents = 0;
    }
    settleGreedily(currency, rest, transfers);
  }
  return transfers;
};

/** The earlier of two "YYYY-MM-DD" days; either may be missing. */
export const earlierDay = (a: unknown, b: unknown): string | null => {
  const days = [a, b].filter((d): d is string => typeof d === "string" && DATE_RE.test(d));
  return days.length ? days.sort()[0] : null;
};

/**
 * The earliest "split from" a member may pick when turning splitting on or moving its
 * start: the 1st of last month. Bounds the backfill (one stamp per entry) to about two
 * months whatever a log's age; firestore.rules checks the same (earliestSplitSince).
 * `today` is "YYYY-MM-DD".
 */
export const earliestSplitSince = (today: string): string => {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  const [py, pm] = m === 1 ? [y - 1, 12] : [y, m - 1];
  return `${py}-${String(pm).padStart(2, "0")}-01`;
};

/**
 * Whether a change to a log's split settings changes which entries count: turning it on
 * or off, or moving `since`. Proportions alone never do (entries keep their stamps).
 */
export const splitScopeChanged = (
  before: SplitSettings | null | undefined,
  after: SplitSettings | null | undefined,
): boolean => (before?.on ?? false) !== (after?.on ?? false) || before?.since !== after?.since;

/**
 * An entry write that only stamped a default split onto an entry that had none (the
 * server's own stamp): the write that stamped it already recomputed with that split.
 */
export const isStampOnly = (
  before: (SplitEntry & { note?: unknown; position?: unknown }) | undefined,
  after: (SplitEntry & { note?: unknown; position?: unknown }) | undefined,
): boolean => {
  if (!before || !after) return false;
  if (storedParts(before) || !storedParts(after)) return false;
  // A split someone picked is a real change; only a default stamp matches what the last
  // recompute already resolved for the unstamped entry.
  const mode = (after.split as { mode?: unknown }).mode;
  if (mode !== "default" && mode !== "paused") return false;
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  keys.delete("split");
  for (const k of keys) {
    const a = (before as Record<string, unknown>)[k];
    const b = (after as Record<string, unknown>)[k];
    if (a === b) continue;
    // Timestamps and references compare by value.
    if (a && b && typeof a === "object" && typeof b === "object") {
      const eq = (a as { isEqual?: (o: unknown) => boolean }).isEqual;
      if (typeof eq === "function" && eq.call(a, b)) continue;
    }
    return false;
  }
  return true;
};

/**
 * One split backfill at a time per log (PR #418 review: a burst of changes, such as the
 * switch flipped back and forth, ran a full backfill each, all at once). Kept on
 * ledgers/{id}/balances/backfill, server-only.
 * - `until`: when the running backfill's claim lapses (ms); 0 when none is running.
 * - `pending`: changes arrived meanwhile; `from` is the earliest day they reach back to
 *   (null: every month).
 */
export type BackfillLock = { until: number; pending: boolean; from: string | null };

export const BACKFILL_CLAIM_MS = 6 * 60 * 1000; // past the function's 300s timeout

const earliest = (a: string | null, b: string | null): string | null =>
  a === null || b === null ? null : a < b ? a : b;

const lockOf = (raw: unknown): BackfillLock => {
  const r = (raw ?? {}) as Partial<BackfillLock>;
  return {
    until: typeof r.until === "number" ? r.until : 0,
    pending: r.pending === true,
    from: typeof r.from === "string" ? r.from : null,
  };
};

/**
 * A backfill asking to run from `from`: it runs (taking over anything left pending by a
 * claim that lapsed), or, while another is running, leaves its range for that one to
 * pick up when it finishes.
 */
export const claimBackfill = (
  raw: unknown,
  from: string | null,
  nowMs: number,
): { run: false; lock: BackfillLock } | { run: true; from: string | null; lock: BackfillLock } => {
  const lock = lockOf(raw);
  if (lock.until > nowMs) {
    return {
      run: false,
      lock: { ...lock, pending: true, from: lock.pending ? earliest(lock.from, from) : from },
    };
  }
  return {
    run: true,
    from: lock.pending ? earliest(lock.from, from) : from,
    lock: { until: nowMs + BACKFILL_CLAIM_MS, pending: false, from: null },
  };
};

/**
 * A backfill finishing: if changes arrived while it ran, it goes again from the earliest
 * of them (with a fresh claim); otherwise it lets go.
 */
export const finishBackfill = (
  raw: unknown,
  nowMs: number,
):
  | { again: false; lock: BackfillLock }
  | { again: true; from: string | null; lock: BackfillLock } => {
  const lock = lockOf(raw);
  if (lock.pending) {
    return {
      again: true,
      from: lock.from,
      lock: { until: nowMs + BACKFILL_CLAIM_MS, pending: false, from: null },
    };
  }
  return { again: false, lock: { until: 0, pending: false, from: null } };
};

export type SplitChange = "on" | "off" | "since" | "proportions";

/**
 * What a change to a log's split settings did, for the others' split_changed note:
 * turned it on or off, moved "split from", or changed proportions (the log's or a
 * category's). Null when nothing they'd notice changed.
 */
export const splitChangeKind = (
  before: SplitSettings | null | undefined,
  after: SplitSettings | null | undefined,
): SplitChange | null => {
  const wasOn = before?.on === true;
  const isOn = after?.on === true;
  if (wasOn !== isOn) return isOn ? "on" : "off";
  if (!isOn) return null;
  if (before?.since !== after?.since) return "since";
  const same = (a: unknown, b: unknown) =>
    JSON.stringify(canonParts(a)) === JSON.stringify(canonParts(b));
  if (!same(before?.weights, after?.weights)) return "proportions";
  const cats = new Set([
    ...Object.keys(before?.byCategory ?? {}),
    ...Object.keys(after?.byCategory ?? {}),
  ]);
  for (const cat of cats) {
    if (!same(before?.byCategory?.[cat], after?.byCategory?.[cat])) return "proportions";
  }
  return null;
};

const canonParts = (parts: unknown) =>
  Object.entries(cleanParts(parts as SplitParts | undefined)).sort(([a], [b]) => (a < b ? -1 : 1));
