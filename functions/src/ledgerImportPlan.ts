/**
 * Pure helpers for the importLedgerEntries callable (bulk import from MoneyForward / YNAB).
 * Kept free of firebase imports so they run in the root Vitest suite.
 */
import { createHash } from "node:crypto";
import { CREDIT, INCOME_CATEGORY, PAYMENT, PAYMENTS_CATEGORY } from "./ledgerAggregate";
import { EntrySplit, needsStamp, resolveSplit, SplitEntry, SplitLog } from "./splitPlan";

export const IMPORT_SOURCES = ["moneyforward", "ynab"] as const;
export type ImportSource = (typeof IMPORT_SOURCES)[number];

/** Rows per call. The client splits bigger files; this keeps one call well under timeouts. */
export const MAX_IMPORT_ROWS = 500;

/** Mirrors MAX_NOTE_LENGTH in src/utils/ledger.ts and validEntry in firestore.rules. */
const MAX_NOTE_LENGTH = 140;
const MAX_EXTERNAL_ID_LENGTH = 512;

const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const CURRENCY_RE = /^[A-Z]{3}$/;
const DATE_RE = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/**
 * One row to import. What it becomes:
 * - a ledger category: spending (money out) or a refund (`flow: "in"`, kind "credit");
 * - INCOME_CATEGORY: income (money in only);
 * - PAYMENTS_CATEGORY with `with`: a payment (split costs), from the importer to `with`
 *   for money out (a loan, or paying them back), from `with` to the importer for money in.
 */
export type ImportEntryRow = {
  externalId: string;
  date: string; // YYYY-MM-DD
  amount: number;
  currency: string;
  categoryId: string;
  note?: string;
  /** "in": money that came in. Absent: money out. */
  flow?: "in";
  /** A payment's other side: a member's uid or a person's id. */
  with?: string;
  /**
   * Split costs: the importer's alone ("just mine"), not the log's default split. A bank
   * export is mostly personal spending, so the import asks which categories are shared.
   */
  mine?: true;
};

export type ImportRequest = {
  ledgerId: string;
  source: ImportSource;
  /** Still untrusted: check with parseImportRows once the ledger's categories are known. */
  rows: unknown[];
};

const isRealDate = (date: string): boolean => {
  const m = DATE_RE.exec(date);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCDate() === Number(m[3]);
};

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The fields every row needs, whether it's being checked or imported. */
export type ImportCheckRow = Pick<
  ImportEntryRow,
  "externalId" | "date" | "amount" | "currency" | "flow"
>;

const parseCheckRow = (raw: unknown): ImportCheckRow | null => {
  if (!raw || typeof raw !== "object") return null;
  const { externalId, date, amount, currency, flow } = raw as Record<string, unknown>;
  if (
    typeof externalId !== "string" ||
    externalId.length === 0 ||
    externalId.length > MAX_EXTERNAL_ID_LENGTH
  ) {
    return null;
  }
  if (typeof date !== "string" || !isRealDate(date)) return null;
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0) return null;
  if (typeof currency !== "string" || !CURRENCY_RE.test(currency)) return null;
  if (flow !== undefined && flow !== "in") return null;
  return {
    externalId,
    date,
    amount: round2(amount),
    currency,
    ...(flow === "in" ? { flow: "in" as const } : {}),
  };
};

/**
 * Who an import may name besides the log's categories: `categoryIds` (active, not linked
 * sublog lines) and `counterparts`, the people a payment can be with (the log's other
 * members and its people, only while it has splitting set up; empty otherwise).
 */
export type ImportTargets = {
  categoryIds: ReadonlySet<string>;
  counterparts: ReadonlySet<string>;
};

/**
 * An import row's money: a positive amount is money out, a negative one money in. Signed
 * on the wire, not flagged, so that an importLedgerEntries from before money in (it takes
 * only amounts above 0) rejects the whole batch rather than writing a refund as spending,
 * whichever of the import functions a deploy has reached (PR #435 review).
 */
const parseImportBase = (raw: unknown): ImportCheckRow | null => {
  if (!raw || typeof raw !== "object") return null;
  const { amount, flow } = raw as Record<string, unknown>;
  if (flow !== undefined) return null;
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount === 0) return null;
  const base = parseCheckRow({ ...raw, amount: Math.abs(amount) });
  return base && { ...base, ...(amount < 0 ? { flow: "in" as const } : {}) };
};

const parseRow = (raw: unknown, targets: ImportTargets): ImportEntryRow | null => {
  const base = parseImportBase(raw);
  if (!base) return null;
  const { categoryId, note, mine, with: other } = raw as Record<string, unknown>;
  if (typeof categoryId !== "string") return null;
  if (categoryId === PAYMENTS_CATEGORY) {
    if (typeof other !== "string" || !targets.counterparts.has(other)) return null;
  } else {
    if (other !== undefined) return null;
    if (categoryId === INCOME_CATEGORY ? base.flow !== "in" : !targets.categoryIds.has(categoryId))
      return null;
  }
  if (note !== undefined && (typeof note !== "string" || note.length > MAX_NOTE_LENGTH)) {
    return null;
  }
  if (mine !== undefined && typeof mine !== "boolean") return null;
  const trimmed = typeof note === "string" ? note.trim() : "";
  return {
    ...base,
    categoryId,
    ...(trimmed ? { note: trimmed } : {}),
    ...(typeof other === "string" ? { with: other } : {}),
    ...(mine === true ? { mine: true as const } : {}),
  };
};

/**
 * Validate the shape of untrusted callable input (for both checkLedgerImport and
 * importLedgerEntries). Returns an error message on failure.
 */
export const parseImportRequest = (data: unknown): ImportRequest | string => {
  if (!data || typeof data !== "object") return "Expected { ledgerId, source, rows }.";
  const { ledgerId, source, rows } = data as Record<string, unknown>;
  if (typeof ledgerId !== "string" || !ID_RE.test(ledgerId)) return "Invalid ledgerId.";
  if (!IMPORT_SOURCES.includes(source as ImportSource)) return "Unknown import source.";
  if (!Array.isArray(rows) || rows.length === 0) return "No rows to import.";
  if (rows.length > MAX_IMPORT_ROWS) return `At most ${MAX_IMPORT_ROWS} rows per call.`;
  return { ledgerId, source: source as ImportSource, rows };
};

/**
 * Validate rows against the ledger's categories and people. All-or-nothing: the client
 * already parsed and previewed the file, so a bad row means a bug, and a partial import
 * would be confusing.
 */
export const parseImportRows = (
  rows: ReadonlyArray<unknown>,
  targets: ImportTargets,
): ImportEntryRow[] | string => {
  const parsed: ImportEntryRow[] = [];
  for (const [i, raw] of rows.entries()) {
    const row = parseRow(raw, targets);
    if (!row) return `Row ${i + 1} is invalid.`;
    parsed.push(row);
  }
  return parsed;
};

/**
 * Deterministic entry id, so importing the same row twice hits the same document and the
 * second create is skipped. Scoped to the importer's uid: two members importing their own
 * exports never collide, even if the source app reuses ids across accounts.
 */
export const importEntryId = (source: ImportSource, uid: string, externalId: string): string =>
  `imp_${source}_${createHash("sha1").update(`${uid}\n${externalId}`).digest("hex")}`;

/**
 * The split an imported expense is written with, as splitStamp would give it, except that
 * a row marked `mine` is the importer's alone while splitting is on. Rows the log's
 * splitting doesn't reach (before "split from", no splitting set up) get none, and while
 * splitting is paused every row is the payer's alone anyway.
 */
export const importSplitStamp = (
  log: SplitLog,
  row: Pick<ImportEntryRow, "mine"> & SplitEntry & { authorUid: string },
): { split?: EntrySplit } => {
  // Payments and income never split (needsStamp says so too, given their kind).
  if (!needsStamp(log, row)) return {};
  if (row.mine && log.split?.on === true) {
    return { split: { parts: { [row.authorUid]: 1 }, mode: "mine" } };
  }
  return { split: resolveSplit(log, row) };
};

/**
 * The people a payment in this log may be with: its other members and its people (not
 * removed), only while it has splitting set up (balances follow payments only then).
 */
export const importCounterparts = (
  ledger: { split?: unknown; memberUids?: unknown; people?: unknown } | undefined,
  uid: string,
): Set<string> => {
  if (!ledger?.split || typeof ledger.split !== "object") return new Set();
  const members = Array.isArray(ledger.memberUids)
    ? (ledger.memberUids as unknown[]).filter((u): u is string => typeof u === "string")
    : [];
  const people = Array.isArray(ledger.people)
    ? (ledger.people as Array<{ id?: unknown; removed?: unknown }>)
        .filter((p) => p && typeof p.id === "string" && p.removed !== true)
        .map((p) => p.id as string)
    : [];
  return new Set([...members, ...people].filter((id) => id && id !== uid));
};

/**
 * What a row adds to its entry besides the common fields: its kind, a payment's two
 * sides, and the split it's stamped with (spending and refunds only).
 */
export const importEntryFields = (
  log: SplitLog,
  row: ImportEntryRow,
  uid: string,
): {
  categoryId: string;
  kind?: typeof CREDIT | typeof PAYMENT;
  from?: string;
  to?: string;
  split?: EntrySplit;
} => {
  if (row.categoryId === PAYMENTS_CATEGORY && row.with) {
    const [from, to] = row.flow === "in" ? [row.with, uid] : [uid, row.with];
    return { categoryId: PAYMENTS_CATEGORY, kind: PAYMENT as typeof PAYMENT, from, to };
  }
  const kind = row.flow === "in" ? { kind: CREDIT as typeof CREDIT } : {};
  const entry = {
    amount: row.amount,
    currency: row.currency,
    categoryId: row.categoryId,
    date: row.date,
    month: row.date.slice(0, 7),
    ...kind,
    authorUid: uid,
    mine: row.mine,
  };
  return { categoryId: row.categoryId, ...kind, ...importSplitStamp(log, entry) };
};

/** YYYY-MM months touched by a batch, sorted. */
export const importMonths = (rows: ReadonlyArray<Pick<ImportEntryRow, "date">>): string[] =>
  [...new Set(rows.map((r) => r.date.slice(0, 7)))].sort();

/**
 * Should recomputeLedgerMonth skip this write? Only the creation of an imported entry: the
 * callable recomputes, alerts and rewards once for the whole batch instead of once per
 * entry. Later edits to an imported entry recompute as usual.
 */
export const isImportCreate = (
  before: unknown,
  after: { importBatchId?: unknown } | undefined,
): boolean => !before && typeof after?.importBatchId === "string";

/** Validate rows for checkLedgerImport, which runs before categories are mapped. */
export const parseCheckRows = (rows: ReadonlyArray<unknown>): ImportCheckRow[] | string => {
  const parsed: ImportCheckRow[] = [];
  for (const [i, raw] of rows.entries()) {
    const row = parseCheckRow(raw);
    if (!row) return `Row ${i + 1} is invalid.`;
    parsed.push(row);
  }
  return parsed;
};

/**
 * An existing ledger entry, as far as duplicate matching needs it. `flow`: which way the
 * money went for the importer: "out" for spending (anyone's) and payments from them,
 * "in" for refunds and income (anyone's) and payments to them.
 */
export type ExistingEntry = {
  id: string;
  date: string;
  amount: number;
  currency: string;
  flow: "in" | "out";
  note?: string;
  authorName?: string;
};

/**
 * Which way an existing entry's money went, for the importer `uid`; null for a payment
 * between two other people, which no row of theirs can be a copy of.
 */
export const existingFlow = (
  entry: { kind?: unknown; from?: unknown; to?: unknown },
  uid: string,
): "in" | "out" | null => {
  if (entry.kind === PAYMENT) {
    if (entry.from === uid) return "out";
    if (entry.to === uid) return "in";
    return null;
  }
  return entry.kind === CREDIT ? "in" : "out";
};

/** What the import preview shows for a row that may already be in the ledger. */
export type DuplicateMatch = { entryId: string; note?: string; authorName?: string };

/**
 * Rows that look like entries already in the ledger: same day, currency, amount and way
 * the money went as an existing entry that isn't this row's own earlier import (those are
 * matched by id and skipped outright). Catches a hand-logged copy of a bank row, another
 * member's import of the same receipt, a payback the other person already recorded, and
 * a YNAB row whose payee or memo was edited after it was imported.
 *
 * One-to-one, in file order: two coffees in the file against one logged coffee flags only
 * the first, so a genuine second purchase isn't hidden.
 */
export const findPossibleDuplicates = (
  rows: ReadonlyArray<ImportCheckRow>,
  existing: ReadonlyArray<ExistingEntry>,
  ownEntryIds: ReadonlySet<string>,
): Record<string, DuplicateMatch> => {
  const key = (e: { date: string; currency: string; amount: number; flow?: string }) =>
    `${e.date}|${e.currency}|${round2(e.amount)}|${e.flow === "in" ? "in" : "out"}`;
  const pool = new Map<string, ExistingEntry[]>();
  for (const entry of existing) {
    if (ownEntryIds.has(entry.id)) continue;
    const k = key(entry);
    pool.set(k, [...(pool.get(k) ?? []), entry]);
  }
  const matches: Record<string, DuplicateMatch> = {};
  for (const row of rows) {
    const candidate = pool.get(key(row))?.shift();
    if (!candidate) continue;
    matches[row.externalId] = {
      entryId: candidate.id,
      ...(candidate.note ? { note: candidate.note } : {}),
      ...(candidate.authorName ? { authorName: candidate.authorName } : {}),
    };
  }
  return matches;
};
