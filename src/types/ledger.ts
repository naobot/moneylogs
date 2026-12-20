import { DocumentReference, Timestamp } from "firebase/firestore";
import { Currency } from "./user";
import type { ScheduleRepeat } from "../../functions/src/schedulePlan";
import type { EntrySplit, SplitSettings } from "../../functions/src/splitPlan";

export type { EntrySplit, SplitMode, SplitParts } from "../../functions/src/splitPlan";

/**
 * Financial-mode ("ledger") types.
 *
 * Ledgers live in their own `ledgers` collection, separate from social `log_groups`,
 * so they can be locked down to members in Firestore rules without affecting
 * social groups (which allow spectators).
 */

export type CurrencyAmounts = Record<Currency, number>;

export type LedgerCategory = {
  id: string; // stable id; entries reference this, never the name
  name: string;
  order: number;
  archived?: boolean; // soft delete so historical entries still resolve
  /** A fixed cost (rent, bills); unset falls back to the defaults. See isFixedCategory. */
  fixed?: boolean;
  /** One emoji the members picked, shown beside the name in the log. See categoryEmoji. */
  emoji?: string;
  budget?: CurrencyAmounts; // reserved for budgets (monthly, per currency)
  /**
   * This category is another ledger (a sublog) rolled up: its amounts come from
   * rollups/, never from entries here. Set and ended only by the link/unlink functions;
   * category edits must carry it through. With `unlinkedAt`, past months only. It names
   * the link, never the sublog's ledger: members of both logs find the sublog by
   * matching `linkId` against their own logs' parentLink (src/utils/sublogs.ts).
   */
  sublog?: { linkId: string; linkedAt?: Timestamp; unlinkedAt?: Timestamp };
};

// ledgers/{ledgerId}
export type Ledger = {
  id: string;
  title: string;
  max_participants: number;
  members: Array<DocumentReference>; // user doc refs (matches log_groups for reuse)
  memberUids: Array<string>; // auth uids — used by security rules and list queries
  categories: Array<LedgerCategory>;
  /**
   * The month's total budget per currency: expected income, or a cap on spending. When
   * set, all spending counts against it and category budgets are carved out of it (see
   * budgetLines in functions/src/ledgerBudget.ts). Unset: the category budgets' sum.
   */
  monthlyBudget?: CurrencyAmounts;
  defaultCurrency: Currency;
  createdAt: Timestamp;
  /** Auth uid of the creator. Older ledgers lack it; memberUids[0] is the creator there. */
  createdBy?: string;
  /** Set by the deleteLog function while the ledger is being removed. */
  deleting?: boolean;
  /**
   * This ledger is a sublog: from `since` ("YYYY-MM") on, entries by people who are also
   * in the parent count as the parent's `categoryId`. Written only by Cloud Functions.
   * No parent id: members who aren't in the parent mustn't learn it (an id is enough to
   * join a ledger with room). Members of both find it by matching `linkId`.
   */
  parentLink?: {
    linkId: string;
    categoryId: string;
    since: string;
    linkedBy: string;
    linkedAt?: Timestamp;
  };
  /** Has (or had) sublogs, so its months take in rollups/. Written only by functions. */
  hasRollups?: boolean;
  /**
   * Split costs (functions/src/splitPlan.ts): whether it's on, from which day, and the
   * log's and categories' proportions. Any member can change it. Absent: never set up.
   */
  split?: LedgerSplit;
  /** People without an account, added by name (split costs). Ids start "p-". */
  people?: LedgerPerson[];
  /** The ids in `people`, for the rules (like memberUids beside members). */
  peopleIds?: string[];
};

export type LedgerSplit = SplitSettings & {
  on: boolean;
  since: string;
  updatedBy: string;
  updatedAt: Timestamp;
};

/** Someone without a moneylogs account who shares costs or money in a log. */
export type LedgerPerson = {
  id: string;
  name: string;
  /** Who added them (a member's uid). */
  addedBy: string;
  /** Hidden from pickers; kept while anything still names them. */
  removed?: boolean;
};

/**
 * "credit": money in, the amount still positive. "payment": money between two people
 * (split costs), under PAYMENTS_CATEGORY with `from` and `to`.
 */
export type EntryKind = "credit" | "payment";

// ledgers/{ledgerId}/entries/{entryId}
export type LedgerEntry = {
  id: string;
  amount: number;
  currency: Currency;
  categoryId: string;
  /**
   * "credit": money in, the amount still positive. A refund against its category, or
   * income under INCOME_CATEGORY. Unset: spending. See functions/src/ledgerAggregate.ts.
   */
  kind?: EntryKind;
  date: string; // "YYYY-MM-DD" — entrant's wall-clock day
  month: string; // "YYYY-MM" — derived from date, used for queries
  note?: string;
  author: DocumentReference;
  authorUid: string;
  authorName: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  /** Set on entries brought in by importLedgerEntries (MoneyForward / YNAB). */
  importSource?: "moneyforward" | "ynab";
  importBatchId?: string;
  /** Set on entries a scheduled payment logged (functions/src/scheduledEntries.ts). */
  scheduleId?: string;
  /**
   * Where its author dragged it within its day, on the createdAt-millis scale; unset:
   * by createdAt. See entryRank in utils/ledgerEntries.ts.
   */
  position?: number;
  /** Split costs: who shares it and in what proportion, as it was logged. */
  split?: EntrySplit;
  /** Split costs: a person without an account paid for it, not the author. */
  paidBy?: string;
  /** A payment's two sides (kind "payment"): a member's uid or a person's id. */
  from?: string;
  to?: string;
  /**
   * "Don't count in my budget": an exceptional purchase kept out of budgets and habits,
   * like a fixed cost nobody expected (isOneOff). Only ever true; unset otherwise.
   */
  oneOff?: true;
};

/**
 * ledgers/{ledgerId}/schedules/{scheduleId}: a scheduled payment on a fixed category,
 * logged as an entry by its owner on each due day (functions/src/schedulePlan.ts).
 */
export type LedgerSchedule = {
  id: string;
  categoryId: string;
  /** Becomes each entry's note. */
  label: string;
  amount: number;
  currency: Currency;
  repeat: ScheduleRepeat;
  /** Who set it up: the author of its entries, and the only one who can change it. */
  ownerUid: string;
  ownerDocId: string;
  paused?: boolean;
  /** "YYYY-MM-DD" in the owner's zone. Server-written; absent while paused or booking. */
  nextDue?: string;
  /** "YYYY-MM-DD", the last day it logged. Server-written. */
  lastLogged?: string;
};

// ledgers/{ledgerId}/months/{YYYY-MM} — derived, backend-written summary
export type LedgerMonth = {
  month: string;
  entryCount: number;
  totals: CurrencyAmounts;
  byCategory: Record<string, CurrencyAmounts>;
  byMember: Record<string, CurrencyAmounts>;
  byDay: Record<string, CurrencyAmounts>; // keyed "DD"
  /** Entries that came in from sublogs, per linked category; not in entryCount. */
  rolledUp?: Record<string, number>;
  /** Income per currency, kept apart from the (net) spending above. Absent: none. */
  income?: CurrencyAmounts;
  /** Payments per day, already inside byDay and totals (see withoutPayments). */
  paymentsByDay?: Record<string, CurrencyAmounts>;
  /**
   * byDay split by category (see withoutFixedCosts), one-offs under ONE_OFF_LINE. Absent on
   * months summarised before Dec 2026.
   */
  byDayCategory?: Record<string, Record<string, CurrencyAmounts>>;
  /** One-offs per category, already inside byCategory (see isOneOff). Absent: none. */
  oneOffByCategory?: Record<string, CurrencyAmounts>;
  /**
   * A parent's only: its sublogs' fixed costs per linked line, already inside byCategory
   * (MonthAggregate.sublogFixedByCategory). Absent: none.
   */
  sublogFixedByCategory?: Record<string, CurrencyAmounts>;
  /** Split costs: balances this month, per participant (+ owed, − owes). */
  splitNet?: Record<string, CurrencyAmounts>;
  computedAt: Timestamp;
};

// ledgers/{ledgerId}/balances/current — derived, backend-written (split costs)
export type LedgerBalances = {
  /** Everyone's balance per currency: + is owed money, − owes. */
  net: Record<string, CurrencyAmounts>;
  byMonth: Record<string, Record<string, CurrencyAmounts>>;
  computedAt: Timestamp;
};

// ledgers/{parentId}/rollups/{YYYY-MM}__{linkId} — derived, backend-written
export type LedgerRollup = Omit<LedgerMonth, "rolledUp"> & {
  linkId: string;
  categoryId: string;
  countByDay: Record<string, number>; // entries per day, keyed "DD"
  /** One-offs per day, already in byDay. Absent: none. */
  oneOffByDay?: Record<string, CurrencyAmounts>;
  /** One-offs per member, already in byMember. Absent: none. */
  oneOffByMember?: Record<string, CurrencyAmounts>;
  /** Spending in the sublog's own fixed categories per day / member, already in byDay / byMember. */
  fixedByDay?: Record<string, CurrencyAmounts>;
  fixedByMember?: Record<string, CurrencyAmounts>;
  /** Worked out with the sublog's fixed categories (absent on roll-ups before Dec 2026). */
  fixedSplit?: true;
  names?: Record<string, string>; // counted authors' display names, by uid
  /** The link has ended: this month keeps its totals and is never rebuilt. */
  frozen?: boolean;
};

// Fields a client supplies when creating or editing an entry.
export type LedgerEntryInput = {
  amount: number;
  currency: Currency;
  categoryId: string;
  kind?: EntryKind;
  date: string;
  note?: string;
  /** Split costs: the entry's own split; absent, the log's default (the server stamps it). */
  split?: EntrySplit;
  /** Split costs: a person without an account who paid; absent, the author paid. */
  paidBy?: string;
  /** A payment's two sides (kind "payment"; one of them the author). */
  from?: string;
  to?: string;
  /** Kept out of budgets and habits (LedgerEntry.oneOff); absent, it counts as usual. */
  oneOff?: boolean;
};

/**
 * One of your past notes in a log, for the note autocomplete. Kept per member at
 * ledgers/{id}/noteSuggestions/{uid} by the updateNoteSuggestions function
 * (functions/src/noteSuggestionsPlan.ts), keyed by the note's normalised form.
 */
export type NoteSuggestion = {
  note: string;
  /** The category it was last logged under. */
  categoryId: string;
  /** Set when its last use was money in. */
  kind?: "credit";
  count: number;
  /** YYYY-MM-DD of its latest use. */
  lastDate: string;
  /** Its spellings as written, which the server finds its entries by (unused here). */
  variants?: string[];
};
