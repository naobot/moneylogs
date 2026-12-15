import { Currency } from "@/types/user";

/** Which app a file (or, later, a sync) came from. Stored on imported entries. */
export type ImportSource = "moneyforward" | "ynab";

/**
 * One row read from another app, normalised but not yet mapped to a ledger. Amounts are
 * always positive; `flow` says which way the money went. What a row becomes depends on
 * what its category is mapped to: spending or a refund in a category, income, or (in a
 * log that splits costs) a loan or payback with someone.
 */
export type ImportRow = {
  /**
   * Stable id for the row in its source app, so re-importing the same row is a no-op.
   * The backend hashes it (with the importer's uid) into the entry's doc id.
   */
  externalId: string;
  date: string; // YYYY-MM-DD
  amount: number; // > 0
  currency: Currency;
  /** The source app's category label; mapped to a ledger category before import. */
  sourceCategory: string;
  note?: string;
  /** "in": money that came in (a refund, income, a payback). Absent: money out. */
  flow?: "in";
  /** A transfer between accounts (a loan or payback, or just moving money). */
  transfer?: true;
};

/**
 * Why rows were left out, so the preview can say "left out: 2 excluded". Transfers and
 * income are rows now (their categories start as "skip" in the mapping).
 */
export type SkipReason = "zero" | "excluded" | "invalid";

export type ParseResult = {
  rows: ImportRow[];
  skipped: Record<SkipReason, number>;
};

export const emptySkipped = (): Record<SkipReason, number> => ({
  zero: 0,
  excluded: 0,
  invalid: 0,
});
