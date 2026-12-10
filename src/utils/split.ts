/**
 * Split costs on the client: who can share a log's costs, the people without an account,
 * and the settings writes. The maths lives in functions/src/splitPlan.ts, shared with
 * the server; it's re-exported here so screens import from one place.
 */
import type { Ledger, LedgerPerson, LedgerSplit, SplitParts } from "@/types/ledger";
import type { Currency } from "@/types/user";
import { formatAmount } from "@/utils/ledgerEntries";
import { MAX_PEOPLE, MAX_PERSON_NAME, cleanParts } from "../../functions/src/splitPlan";
import { isPlaceholder } from "../../functions/src/ledgerAggregate";

export {
  MAX_PEOPLE,
  MAX_PERSON_NAME,
  cleanParts,
  defaultParts,
  earliestSplitSince,
  entryShares,
  resolveSplit,
  settleUpPlan,
} from "../../functions/src/splitPlan";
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
  Object.fromEntries(Object.entries(net?.[id] ?? {}).filter(([, n]) => Math.round(n * 100) !== 0));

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
