/**
 * Split costs on the client: who can share a log's costs, the people without an account,
 * and the settings writes. The maths lives in functions/src/splitPlan.ts, shared with
 * the server; it's re-exported here so screens import from one place.
 */
import type {
  EntrySplit,
  Ledger,
  LedgerEntry,
  LedgerPerson,
  LedgerSplit,
  SplitParts,
} from "@/types/ledger";
import type { Currency } from "@/types/user";
import { formatAmount } from "@/utils/ledgerEntries";
import {
  MAX_PEOPLE,
  MAX_PERSON_NAME,
  cleanParts,
  entryShares,
  roundToUnit,
} from "../../functions/src/splitPlan";
import { isPlaceholder } from "../../functions/src/ledgerAggregate";

export {
  MAX_PEOPLE,
  MAX_PERSON_NAME,
  cleanParts,
  defaultParts,
  earliestSplitSince,
  entryShares,
  inSplitScope,
  resolveSplit,
  roundToUnit,
  settleUpPlan,
  splitLogOf,
  storedParts,
} from "../../functions/src/splitPlan";
export type { SplitLog } from "../../functions/src/splitPlan";
export { isPlaceholder };

/** Someone who can share a log's costs. */
export type Participant = {
  /** A member's auth uid, or a person's "p-…" id. */
  id: string;
  /** Display name; a member whose profile is still loading has none yet. */
  name: string | undefined;
  kind: "member" | "person";
  you: boolean;
};

/**
 * The log's members (in join order, you first) and then its people without an account,
 * leaving out people who were removed. `names` maps a member's user doc id to their name.
 */
export const splitParticipants = (
  ledger: Pick<Ledger, "memberUids" | "members" | "people">,
  names: (userDocId: string) => string | undefined,
  myUid: string | undefined,
): Participant[] => {
  const members = (ledger.memberUids ?? []).map((uid, i) => ({
    id: uid,
    name: ledger.members?.[i] ? names(ledger.members[i].id) : undefined,
    kind: "member" as const,
    you: uid === myUid,
  }));
  members.sort((a, b) => Number(b.you) - Number(a.you));
  const people = activePeople(ledger).map((p) => ({
    id: p.id,
    name: p.name,
    kind: "person" as const,
    you: false,
  }));
  return [...members, ...people];
};

/** People without an account still in use (not removed). */
export const activePeople = (ledger: Pick<Ledger, "people">): LedgerPerson[] =>
  peopleOf(ledger).filter((p) => !p.removed);

/**
 * A log's people, skipping any record that isn't one (the rules check new ones, but a
 * bad record mustn't break the log for everyone, PR #420 review).
 */
export const peopleOf = (ledger: { people?: unknown }): LedgerPerson[] =>
  Array.isArray(ledger.people)
    ? (ledger.people as unknown[]).filter(
        (p): p is LedgerPerson =>
          !!p &&
          typeof p === "object" &&
          typeof (p as LedgerPerson).id === "string" &&
          typeof (p as LedgerPerson).name === "string",
      )
    : [];

/** Whether a log's split costs are on. */
export const splitOn = (ledger: Pick<Ledger, "split">): boolean => ledger.split?.on === true;

/** Whether a log has other members (as opposed to just you and maybe some people). */
export const isSharedLedger = (ledger: Pick<Ledger, "memberUids">): boolean =>
  (ledger.memberUids?.length ?? 0) > 1;

const ID_CHARS = "abcdefghijklmnopqrstuvwxyz0123456789";

/** A new person's id: "p-" and 10 random characters (firestore.rules checks the shape). */
export const newPersonId = (random: () => number = Math.random): string =>
  "p-" +
  Array.from({ length: 10 }, () => ID_CHARS[Math.floor(random() * ID_CHARS.length)]).join("");

export type PersonError = "empty" | "too-long" | "taken" | "full" | "not-square";

/** What's wrong with a new or changed name, if anything. Names are compared ignoring case. */
export const personNameError = (
  name: string,
  people: ReadonlyArray<LedgerPerson>,
  exceptId?: string,
): PersonError | null => {
  const trimmed = name.trim();
  if (!trimmed) return "empty";
  if (trimmed.length > MAX_PERSON_NAME) return "too-long";
  const lower = trimmed.toLowerCase();
  if (activePeopleOf(people).some((p) => p.id !== exceptId && p.name.toLowerCase() === lower))
    return "taken";
  return null;
};

const activePeopleOf = (people: ReadonlyArray<LedgerPerson>) => people.filter((p) => !p.removed);

export const PERSON_ERROR_TEXT: Record<PersonError, string> = {
  empty: "Give them a name.",
  "too-long": `Names can be up to ${MAX_PERSON_NAME} characters.`,
  taken: "Someone in this log already has that name.",
  full: `A log can have up to ${MAX_PEOPLE} people without an account.`,
  "not-square": "They still owe or are owed money. Settle up first.",
};

/**
 * The people list after adding someone. Removed people stay in the list (old entries
 * still name them) and count toward the limit.
 */
export const withPersonAdded = (
  people: ReadonlyArray<LedgerPerson>,
  name: string,
  addedBy: string,
  id: string = newPersonId(),
): LedgerPerson[] | PersonError => {
  if (people.length >= MAX_PEOPLE) return "full";
  const error = personNameError(name, people);
  if (error) return error;
  return [...people, { id, name: name.trim(), addedBy }];
};

export const withPersonRenamed = (
  people: ReadonlyArray<LedgerPerson>,
  id: string,
  name: string,
): LedgerPerson[] | PersonError => {
  const error = personNameError(name, people, id);
  if (error) return error;
  return people.map((p) => (p.id === id ? { ...p, name: name.trim() } : p));
};

/**
 * The people list after removing someone: they're marked removed, not deleted, so entries
 * and payments that name them still show their name.
 */
export const withPersonRemoved = (
  people: ReadonlyArray<LedgerPerson>,
  id: string,
): LedgerPerson[] => people.map((p) => (p.id === id ? { ...p, removed: true } : p));

/**
 * The people list with someone removed put back, under the same id (PR #420 review). Not
 * while someone else in the log has their name (added after they were removed): "taken",
 * so the log never has two people of one name to pick between.
 */
export const withPersonRestored = (
  people: ReadonlyArray<LedgerPerson>,
  id: string,
): LedgerPerson[] | PersonError => {
  const person = people.find((p) => p.id === id);
  if (person && personNameError(person.name, people, id) === "taken") return "taken";
  return people.map((p) => {
    if (p.id !== id) return p;
    const { removed: _removed, ...rest } = p;
    return rest;
  });
};

/**
 * Who Manage lists: everyone not removed, and anyone removed who has a balance again
 * (an entry that squared them was deleted or changed since), so it's never hidden
 * (PR #420 review).
 */
export const peopleToShow = (
  ledger: { people?: unknown },
  net: Record<string, Record<string, number>> | undefined,
): LedgerPerson[] =>
  peopleOf(ledger).filter((p) => !p.removed || Object.keys(openBalance(net, p.id)).length > 0);

/** The ids that can share costs now: members, and people who haven't been removed. */
export const sharingIds = (data: { memberUids?: unknown; people?: unknown }): string[] => [
  ...(Array.isArray(data.memberUids) ? (data.memberUids as string[]) : []),
  ...activePeople({
    people: Array.isArray(data.people) ? (data.people as LedgerPerson[]) : [],
  }).map((p) => p.id),
];

/** Whether split settings give someone a weight, for the log or any category. */
export const namesIn = (split: Partial<SplitDraft>, id: string): boolean =>
  !!split.weights?.[id] || Object.values(split.byCategory ?? {}).some((parts) => !!parts?.[id]);

/** What the ledger doc gets for a people list: the list and its ids, side by side. */
export const peopleFields = (people: ReadonlyArray<LedgerPerson>) => ({
  people: people.map((p) => ({ ...p })),
  peopleIds: people.map((p) => p.id),
});

/** The settings a client writes (who and when are added by the writer). */
export type SplitDraft = Pick<LedgerSplit, "on" | "since" | "weights" | "byCategory">;

/**
 * The split settings with a change applied, cleaned for Firestore: no undefined fields,
 * no empty proportion maps, and weights only for people who can still share.
 */
export const nextSplit = (
  current: Partial<SplitDraft> | undefined,
  change: Partial<SplitDraft>,
  participantIds: ReadonlyArray<string>,
): SplitDraft => {
  const merged = { ...current, ...change };
  const allowed = new Set(participantIds);
  const keep = (parts: SplitParts | undefined) => {
    const cleaned = Object.fromEntries(
      Object.entries(cleanParts(parts)).filter(([id]) => allowed.has(id)),
    );
    return Object.keys(cleaned).length ? cleaned : undefined;
  };
  const weights = keep(merged.weights);
  const byCategory = Object.fromEntries(
    Object.entries(merged.byCategory ?? {})
      .map(([cat, parts]) => [cat, keep(parts)] as const)
      .filter((pair): pair is readonly [string, SplitParts] => !!pair[1]),
  );
  return {
    on: merged.on ?? false,
    since: merged.since ?? "",
    ...(weights ? { weights } : {}),
    ...(Object.keys(byCategory).length ? { byCategory } : {}),
  };
};

/** The category proportions with one category's set (or, given none, cleared). */
export const withCategoryParts = (
  byCategory: Readonly<Record<string, SplitParts>> | undefined,
  categoryId: string,
  parts: SplitParts | undefined,
): Record<string, SplitParts> => {
  const next = { ...byCategory };
  if (parts && Object.keys(parts).length) next[categoryId] = parts;
  else delete next[categoryId];
  return next;
};

/** Whether proportions are all the same (or absent): "equal". */
export const isEqualParts = (parts: SplitParts | undefined): boolean => {
  const values = Object.values(cleanParts(parts));
  return values.every((v) => v === values[0]);
};

/**
 * Proportions in a few words: "equal" (the default among members), "just you" (a solo
 * log's default), "equal · 3" (equal among some), or "2 : 1 : 1" in participant order.
 */
export const partsLabel = (
  parts: SplitParts | undefined,
  participants: ReadonlyArray<Pick<Participant, "id" | "kind">>,
): string => {
  const cleaned = cleanParts(parts);
  const ids = Object.keys(cleaned);
  if (!ids.length)
    return participants.filter((p) => p.kind === "member").length > 1 ? "equal" : "just you";
  if (isEqualParts(cleaned)) return ids.length === 1 ? "one person" : `equal · ${ids.length}`;
  return participants
    .filter((p) => cleaned[p.id])
    .map((p) => formatWeight(cleaned[p.id]))
    .join(" : ");
};

const formatWeight = (n: number) => String(Math.round(n * 100) / 100);

/**
 * Proportions as the editor shows them, one number per participant. With none saved, the
 * default (defaultParts): members 1 each, people without an account 0 (left out). With
 * some saved, anyone they don't name is 0.
 */
export const weightsForEditor = (
  parts: SplitParts | undefined,
  participants: ReadonlyArray<Pick<Participant, "id" | "kind">>,
): Record<string, number> => {
  const cleaned = cleanParts(parts);
  const any = Object.keys(cleaned).length > 0;
  return Object.fromEntries(
    participants.map((p) => [p.id, any ? (cleaned[p.id] ?? 0) : p.kind === "member" ? 1 : 0]),
  );
};

/** Balances that aren't settled for a participant, by currency (non-zero only). */
export const openBalance = (
  net: Record<string, Record<string, number>> | undefined,
  id: string,
): Record<string, number> =>
  // To the currency's smallest coin: a fraction of a yen left by splits stored before
  // they were shared out in whole yen reads as square (PR #423 review).
  Object.fromEntries(
    Object.entries(net?.[id] ?? {})
      .map(([currency, n]) => [currency, roundToUnit(n, currency)] as const)
      .filter(([, n]) => n !== 0),
  );

/** "owes ¥ 4,500 · is owed $ 12.50", or "square". */
export const balanceWords = (balance: Record<string, number>): string => {
  const parts = Object.entries(balance)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([currency, n]) =>
      n < 0
        ? `owes ${formatAmount(-n, currency as Currency)}`
        : `is owed ${formatAmount(n, currency as Currency)}`,
    );
  return parts.length ? parts.join(" · ") : "square";
};

// ——— Splitting one entry (the entry form's split sheet) ———

/** The split sheet's choice, as it edits it. */
export type SheetMode = "equal" | "shares" | "amounts";
export type SheetState = {
  mode: SheetMode;
  /** Just mine: only you pay for it; the rest of the sheet is set aside. */
  mine: boolean;
  /** Who's in (ticked). */
  included: Record<string, boolean>;
  /** Typed weights (shares) or amounts (amounts), by participant. */
  values: Record<string, string>;
};

const num = (raw: string | undefined) => Number((raw ?? "").replace(/,/g, "").trim());

/** The sheet opened on an entry's split, or on the default proportions for a new one. */
export const sheetFrom = (
  split: EntrySplit | null | undefined,
  fallback: SplitParts,
  participants: ReadonlyArray<Pick<Participant, "id">>,
): SheetState => {
  const parts = cleanParts(split?.parts ?? fallback);
  const mode: SheetMode =
    split?.mode === "exact"
      ? "amounts"
      : split?.mode === "shares" || !isEqualParts(parts)
        ? "shares"
        : "equal";
  return {
    mode,
    mine: split?.mode === "mine",
    included: Object.fromEntries(participants.map((p) => [p.id, !!parts[p.id]])),
    values: Object.fromEntries(
      participants.map((p) => [p.id, parts[p.id] ? String(parts[p.id]) : ""]),
    ),
  };
};

export type SheetError = "nobody" | "bad-number" | "sum";

/** What's wrong with the sheet for an entry of `amount`, if anything. */
export const sheetError = (state: SheetState, amount: number): SheetError | null => {
  if (state.mine) return null;
  const ids = Object.keys(state.included).filter((id) => state.included[id]);
  if (!ids.length) return "nobody";
  if (state.mode === "equal") return null;
  const values = ids.map((id) => num(state.values[id]));
  if (values.some((v) => !Number.isFinite(v) || v <= 0 || v > 1e9)) return "bad-number";
  if (state.mode === "amounts" && Number.isFinite(amount)) {
    const cents = Math.round(values.reduce((t, v) => t + v, 0) * 100);
    if (cents !== Math.round(amount * 100)) return "sum";
  }
  return null;
};

/** The split the sheet makes, for an entry you log (`you`: your uid). */
export const sheetSplit = (state: SheetState, you: string): EntrySplit => {
  if (state.mine) return { parts: { [you]: 1 }, mode: "mine" };
  const ids = Object.keys(state.included).filter((id) => state.included[id]);
  if (state.mode === "equal")
    return { parts: Object.fromEntries(ids.map((id) => [id, 1])), mode: "equal" };
  return {
    parts: Object.fromEntries(ids.map((id) => [id, num(state.values[id])])),
    mode: state.mode === "shares" ? "shares" : "exact",
  };
};

/** Each participant's share of `amount` under the sheet as it stands (0 for anyone out). */
export const sheetShares = (
  state: SheetState,
  amount: number,
  you: string,
  currency?: string,
): SplitParts =>
  Number.isFinite(amount) && amount > 0 && !sheetError(state, amount)
    ? entryShares(amount, sheetSplit(state, you).parts, currency)
    : {};

/**
 * The entry form's chip: how this entry will be split, in a few words. Default and equal
 * splits say how many ways and each share; anything else is "custom"; just mine says so.
 */
export const splitChipLabel = (
  split: EntrySplit | null | undefined,
  parts: SplitParts,
  amount: number,
  currency: Currency,
  participants: ReadonlyArray<Participant>,
): string => {
  if (split?.mode === "mine") return "just mine";
  const ids = Object.keys(cleanParts(parts));
  if (ids.length <= 1) {
    const only = participants.find((p) => p.id === ids[0]);
    return !only || only.you ? "just mine" : `÷ all ${only.name ?? "theirs"}`;
  }
  if (!isEqualParts(parts)) return "÷ custom";
  const named = ids.map((id) => participants.find((p) => p.id === id));
  const ways =
    ids.length === 2 && named.some((p) => p?.you)
      ? `you and ${named.find((p) => !p?.you)?.name ?? "someone"}`
      : `split ${ids.length} ways`;
  const each =
    Number.isFinite(amount) && amount > 0
      ? ` · ${formatAmount(roundToUnit(amount / ids.length, currency), currency)} each`
      : "";
  return `÷ ${ways}${each}`;
};

/** The mark an entry row gets for its split: picked by hand, or just the logger's. */
/**
 * An entry row's split mark, from where the viewer stands: "÷ custom", "just mine" on
 * their own entry kept to themselves, and "just Bob's" on someone else's (PR #424
 * review: it said "just mine" to everyone). `authorName` is undefined while it loads,
 * which reads "just theirs" rather than a wrong name.
 */
export const splitMarkWords = (
  entry: Pick<LedgerEntry, "split" | "authorUid" | "paidBy">,
  viewerUid: string | undefined,
  authorName: string | undefined,
): string | null => {
  const mark = entrySplitMark(entry);
  if (mark === "custom") return "÷ custom";
  if (mark !== "mine") return null;
  // Someone else paid for it, and it's all the logger's: "paid by Mum · all mine".
  const word = entry.paidBy ? "all" : "just";
  if (entry.authorUid === viewerUid) return `${word} mine`;
  return authorName ? `${word} ${authorName}'s` : `${word} theirs`;
};

export const entrySplitMark = (entry: Pick<LedgerEntry, "split">): "custom" | "mine" | null => {
  const mode = entry.split?.mode;
  if (mode === "mine") return "mine";
  if (mode === "equal" || mode === "shares" || mode === "exact") return "custom";
  return null;
};

/**
 * What "paid by" means for you, under the entry form: you owe them your share, and your
 * share is your spending, whoever paid (split costs, Dec 2026).
 */
export const paidByEffect = (
  payerName: string,
  yourShare: number,
  amount: number,
  currency: Currency,
  /** The entry's category, to say where your share counts ("food"). */
  categoryName?: string,
): string => {
  const where = categoryName ? `your ${categoryName} spending` : "your spending";
  if (!(amount > 0))
    return `${payerName} paid. You'll owe them your share, and it counts as ${where}.`;
  if (!(yourShare > 0))
    return `${payerName} paid, and none of it is yours: it's not your spending.`;
  const share = formatAmount(yourShare, currency);
  return yourShare >= amount
    ? `You owe ${payerName} ${share}. All of it counts as ${where}.`
    : `You owe ${payerName} ${share}. Your ${share} counts as ${where}.`;
};

/** How the entry form's "paid by" line has the entry split, when someone else paid. */
export type PaidByChoice = "default" | "mine" | "custom";

/** The form's choice for a split: the default, all yours, or one picked in the sheet. */
export const paidByChoice = (split: EntrySplit | null | undefined): PaidByChoice =>
  !split || split.mode === "default" ? "default" : split.mode === "mine" ? "mine" : "custom";

/**
 * The default split, in the "paid by" line's words: "half each" between you and the payer,
 * "equal · 3 ways", "all yours" or, for anything else, "the usual split".
 */
export const defaultChoiceLabel = (
  parts: SplitParts,
  participants: ReadonlyArray<Pick<Participant, "id" | "you">>,
): string => {
  const cleaned = cleanParts(parts);
  const ids = Object.keys(cleaned);
  const you = participants.find((p) => p.you)?.id;
  if (ids.length === 1) return ids[0] === you ? "all mine" : "none of it mine";
  if (!isEqualParts(cleaned)) return "the usual split";
  return ids.length === 2 ? "half each" : `equal · ${ids.length} ways`;
};

/** A payment row's words, from where you stand: "you paid Mum", "Kai paid you". */
export const paymentWords = (
  entry: Pick<LedgerEntry, "from" | "to">,
  you: string | undefined,
  nameOf: (id: string) => string,
): string => {
  const from = entry.from ?? "";
  const to = entry.to ?? "";
  if (from === you) return `you paid ${nameOf(to)}`;
  if (to === you) return `${nameOf(from)} paid you`;
  return `${nameOf(from)} paid ${nameOf(to)}`;
};

/** ML__ key for whether a log's entries list shows payments (per device). */
export const showPaymentsKey = (ledgerId: string) => `ML__show_payments_${ledgerId}`;

/**
 * Split settings without the proportions of categories that no longer exist, or null
 * when there are none to drop.
 */
export const withoutCategorySplits = <S extends { byCategory?: Record<string, SplitParts> }>(
  split: S,
  categoryIds: ReadonlyArray<string>,
): S | null => {
  const byCategory = split.byCategory ?? {};
  const kept = Object.fromEntries(
    Object.entries(byCategory).filter(([id]) => categoryIds.includes(id)),
  );
  if (Object.keys(kept).length === Object.keys(byCategory).length) return null;
  const { byCategory: _dropped, ...rest } = split;
  return (Object.keys(kept).length ? { ...rest, byCategory: kept } : rest) as S;
};
