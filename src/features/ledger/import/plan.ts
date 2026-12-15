import { CurrencyAmounts, LedgerCategory } from "@/types/ledger";
import { INCOME_CATEGORY, PAYMENTS_CATEGORY } from "@/utils/ledger";
import { entryCategories } from "@/utils/ledger";
import { sumByCurrency } from "@/utils/ledgerEntries";
import { storage } from "@/platform";
import { ImportRow, ImportSource } from "./types";

/** Rows per importLedgerEntries call; mirrors MAX_IMPORT_ROWS in functions/src/ledgerImportPlan.ts. */
export const IMPORT_CHUNK_SIZE = 500;

/** A mapping value meaning "leave these rows out". */
export const SKIP = "";

/** A mapping value: income (money in only), under the reserved income category. */
export const INCOME = INCOME_CATEGORY;

const LOAN_PREFIX = `${PAYMENTS_CATEGORY}:`;

/**
 * A mapping value: loans and paybacks with one person (split costs). Money out becomes a
 * payment from you to them, money in a payment from them to you.
 */
export const loanTarget = (participantId: string): string => `${LOAN_PREFIX}${participantId}`;

/** The person a loan mapping value names, if it is one. */
export const loanWith = (value: string | undefined): string | undefined =>
  value?.startsWith(LOAN_PREFIX) ? value.slice(LOAN_PREFIX.length) || undefined : undefined;

/**
 * Whether a mapping value (or a mapped row's categoryId) is a category of the log's own:
 * not skip, income, a loan, or the payments category a loan's rows are sent under.
 */
export const isCategoryTarget = (value: string | undefined): value is string =>
  !!value && value !== INCOME && value !== PAYMENTS_CATEGORY && loanWith(value) === undefined;

/**
 * Source category → what its rows become: a ledger category id, INCOME, a loanTarget, or
 * SKIP.
 */
export type CategoryMapping = Record<string, string>;

/**
 * `moneyIn`: how many of its rows are money in (refunds, income, paybacks). `transfer`:
 * its rows are transfers between accounts.
 */
export type SourceCategory = { name: string; count: number; moneyIn: number; transfer?: true };

/** The file's distinct categories, most rows first (ties by name), for the mapping list. */
export const sourceCategories = (rows: ReadonlyArray<ImportRow>): SourceCategory[] => {
  const counts = new Map<string, SourceCategory>();
  for (const { sourceCategory, flow, transfer } of rows) {
    const entry: SourceCategory = counts.get(sourceCategory) ?? {
      name: sourceCategory,
      count: 0,
      moneyIn: 0,
    };
    entry.count++;
    if (flow === "in") entry.moneyIn++;
    if (transfer) entry.transfer = true;
    counts.set(sourceCategory, entry);
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
};

const normalise = (name: string) => name.trim().toLowerCase();

/**
 * A starting mapping: what this ledger used last time for the same source, else a ledger
 * category with the same name (ignoring case), else skip, so nothing lands in a category
 * the user didn't choose. Only active categories are offered, income only for a source
 * that is all money in, and loans only with the people in `loanWithIds` (the log's other
 * participants, when it splits costs). Transfers and sources that are all money in
 * never match a category by name: they start as skip unless a choice was saved.
 */
export const initialMapping = (
  sources: ReadonlyArray<SourceCategory>,
  categories: ReadonlyArray<LedgerCategory>,
  saved: CategoryMapping = {},
  loanWithIds: ReadonlyArray<string> = [],
): CategoryMapping => {
  const active = entryCategories(categories);
  const activeIds = new Set(active.map((c) => c.id));
  const loanIds = new Set(loanWithIds);
  const byName = new Map(active.map((c) => [normalise(c.name), c.id]));
  return Object.fromEntries(
    sources.map((source) => {
      // A source that is all money in (income, a payback account) is never put in a
      // category without asking: by a matching name or a mapping saved before money in
      // was imported, its income would land as refunds (PR #435 review). Skip, income
      // and loans are still remembered.
      const allIn = source.moneyIn > 0 && source.moneyIn === source.count;
      const remembered = saved[source.name];
      const usable =
        remembered === SKIP ||
        (activeIds.has(remembered) && !allIn) ||
        (remembered === INCOME && allIn) ||
        loanIds.has(loanWith(remembered) ?? "");
      if (remembered !== undefined && usable) return [source.name, remembered];
      // A transfer is no purchase, so no category takes it by name either (PR #435 review):
      // "振替" from a MoneyForward transfer without a description could match one.
      const byNameOk = !allIn && !source.transfer;
      return [source.name, byNameOk ? (byName.get(normalise(source.name)) ?? SKIP) : SKIP];
    }),
  );
};

/**
 * A row for the callable (functions/src/ledgerImportPlan.ts). `categoryId` is a ledger
 * category (money out: spending; in: a refund), INCOME_CATEGORY (income), or
 * PAYMENTS_CATEGORY with `with`, the other person of a loan or payback. `mine`: in a log
 * that splits costs, spending or a refund the importer keeps to themselves rather than
 * splitting the log's usual way.
 */
export type MappedRow = Omit<ImportRow, "sourceCategory"> & {
  categoryId: string;
  with?: string;
  mine?: true;
};

/**
 * Rows ready for the callable, skipped ones dropped (and money out mapped to income,
 * which a saved mapping could do once a source gains outflows). With `shared` (the log
 * splits costs), category rows from a source category not in it are marked `mine`.
 */
export const mapRows = (
  rows: ReadonlyArray<ImportRow>,
  mapping: CategoryMapping,
  shared?: ReadonlySet<string>,
): MappedRow[] =>
  rows.flatMap(({ sourceCategory, ...row }): MappedRow[] => {
    const target = mapping[sourceCategory] ?? SKIP;
    if (target === SKIP) return [];
    if (target === INCOME) return row.flow === "in" ? [{ ...row, categoryId: INCOME }] : [];
    const person = loanWith(target);
    if (person) return [{ ...row, categoryId: PAYMENTS_CATEGORY, with: person }];
    const mine = shared !== undefined && !shared.has(sourceCategory);
    return [{ ...row, categoryId: target, ...(mine ? { mine: true as const } : {}) }];
  });

/** Money out into one of the log's categories: what any import server writes right. */
export const isPlainSpending = (row: MappedRow): boolean =>
  row.flow !== "in" && isCategoryTarget(row.categoryId);

/** What the mapped rows become, for the line under the preview. */
export type MappedKinds = { refunds: number; income: number; payments: number };

export const mappedKinds = (rows: ReadonlyArray<MappedRow>): MappedKinds => ({
  refunds: rows.filter((r) => r.flow === "in" && isCategoryTarget(r.categoryId)).length,
  income: rows.filter((r) => r.categoryId === INCOME).length,
  payments: rows.filter((r) => r.categoryId === PAYMENTS_CATEGORY).length,
});

/**
 * The source categories the "split" question is asked about: imported into a category
 * (spending and refunds split; income and loans don't), with
 * at least one row on or after the log's "split from" day, in the mapping list's order.
 * Rows before it never split, so a category with only those has nothing to decide.
 */
export const splittableSources = (
  sources: ReadonlyArray<SourceCategory>,
  rows: ReadonlyArray<ImportRow>,
  mapping: CategoryMapping,
  since: string | undefined,
): SourceCategory[] => {
  const inScope = sourceCategories(
    rows.filter((r) => isCategoryTarget(mapping[r.sourceCategory]) && !(since && r.date < since)),
  );
  const byName = new Map(inScope.map((c) => [c.name, c]));
  return sources.flatMap((source) => byName.get(source.name) ?? []);
};

/** An existing entry an incoming row may duplicate (same day, currency and amount). */
export type PossibleDuplicate = { entryId: string; note?: string; authorName?: string };

/** What checkLedgerImport found for a file. */
export type ImportCheck = {
  /** External ids of rows this user already imported into the ledger. */
  alreadyImported: ReadonlySet<string>;
  possibleDuplicates: Readonly<Record<string, PossibleDuplicate>>;
  /**
   * Whether the server imports money in and payments (refunds, income, loans). An older
   * one would write a refund as spending, so without this they're left out.
   */
  moneyIn: boolean;
};

export type CheckedRows = {
  /** Rows not imported before: the ones to map and decide on. */
  fresh: ImportRow[];
  /** Fresh rows that look like spending already in the ledger. */
  flagged: ImportRow[];
  /** Fresh rows going ahead: unflagged ones, plus flagged ones the user ticked. */
  toImport: ImportRow[];
  alreadyImported: number;
};

/**
 * Split a file's rows using the duplicate check. Flagged rows stay out unless the user ticks
 * them (`included`), since a match on day and amount is likely, not certain. Without a check
 * (it failed) every row goes ahead; the import still skips this user's earlier imports.
 */
export const splitChecked = (
  rows: ReadonlyArray<ImportRow>,
  check: ImportCheck | undefined,
  included: ReadonlySet<string>,
): CheckedRows => {
  const fresh = check ? rows.filter((r) => !check.alreadyImported.has(r.externalId)) : [...rows];
  const isFlagged = (r: ImportRow) => check?.possibleDuplicates[r.externalId] !== undefined;
  return {
    fresh,
    flagged: fresh.filter(isFlagged),
    toImport: fresh.filter((r) => !isFlagged(r) || included.has(r.externalId)),
    alreadyImported: rows.length - fresh.length,
  };
};

/** `totals`: spending only (money out into a category), before refunds and paybacks. */
export type MonthPreview = { month: string; count: number; totals: CurrencyAmounts };

/** Per-month counts and spending totals for the preview, oldest month first. */
export const previewByMonth = (rows: ReadonlyArray<MappedRow>): MonthPreview[] => {
  const months = new Map<string, MappedRow[]>();
  for (const row of rows) {
    const month = row.date.slice(0, 7);
    months.set(month, [...(months.get(month) ?? []), row]);
  }
  return [...months]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([month, list]) => ({
      month,
      count: list.length,
      totals: sumByCurrency(list.filter((r) => r.flow !== "in" && isCategoryTarget(r.categoryId))),
    }));
};

const mappingKey = (ledgerId: string, source: ImportSource) =>
  `ML__importMapping_${ledgerId}_${source}`;

/** The mapping used last time for this ledger and source, on this device. */
export const readSavedMapping = (ledgerId: string, source: ImportSource): CategoryMapping => {
  const parsed = storage.getJSON(mappingKey(ledgerId, source));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  return Object.fromEntries(
    Object.entries(parsed).filter((e): e is [string, string] => typeof e[1] === "string"),
  );
};

const sharedKey = (ledgerId: string, source: ImportSource) =>
  `ML__importShared_${ledgerId}_${source}`;

/**
 * The source categories split with the log last time for this ledger and source, on this
 * device. Anything not in it imports as just mine.
 */
export const readSavedShared = (ledgerId: string, source: ImportSource): Set<string> => {
  const parsed = storage.getJSON(sharedKey(ledgerId, source));
  if (!Array.isArray(parsed)) return new Set();
  return new Set(parsed.filter((name): name is string => typeof name === "string"));
};

export const saveShared = (
  ledgerId: string,
  source: ImportSource,
  shared: ReadonlySet<string>,
): void => {
  storage.setJSON(sharedKey(ledgerId, source), [...shared].sort());
};

export const saveMapping = (
  ledgerId: string,
  source: ImportSource,
  mapping: CategoryMapping,
): void => {
  // A convenience only: if it doesn't stick, next time the user maps again.
  storage.setJSON(mappingKey(ledgerId, source), mapping);
};
