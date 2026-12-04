import type { LedgerCategory, LedgerEntry } from "@/types/ledger";
import { normaliseText as normalise } from "@/utils/normaliseText";
import { resolveCategory } from "@/utils/ledger";
import { sortEntries } from "@/utils/ledgerEntries";

/** A number as typed: digits, maybe a decimal part ("12", "4.5", "4,50"). */
const NUMBER_RE = /^\d+(?:[.,]\d+)?$/;

/** What a word of the query is matched against, besides the amount. */
const entryText = (entry: LedgerEntry, categories: ReadonlyArray<LedgerCategory>): string =>
  normalise(
    [
      entry.note ?? "",
      resolveCategory(entry.categoryId, categories).name,
      entry.authorName ?? "",
      entry.currency,
      // Money in can be found by how the form puts it.
      entry.kind === "credit" ? "received" : "",
    ].join(" "),
  );

/** "12" finds 12 and 12.50; "12.5" finds 12.5 and 12.55 (not 125); "4,50" finds 4.5. */
const amountMatches = (amount: number, word: string): boolean => {
  const typed = word.replace(",", ".");
  const shown = String(amount);
  if (shown === typed) return true;
  if (!typed.includes(".")) return Math.floor(amount) === Number(typed);
  return Number(typed) === amount || shown.startsWith(typed);
};

/**
 * A log's entries that match every word of `query`, newest first. A word matches the
 * note, the category's name, who logged it, the currency, "received" for money in, or,
 * when it's a number, the amount. An empty query matches nothing.
 */
export const searchEntries = <T extends LedgerEntry>(
  entries: ReadonlyArray<T>,
  categories: ReadonlyArray<LedgerCategory>,
  query: string,
): T[] => {
  const words = normalise(query).split(" ").filter(Boolean);
  // normalise() turns "." into a space, so numbers are read from the raw query.
  const numbers = query
    .trim()
    .split(/\s+/)
    .filter((w) => NUMBER_RE.test(w));
  if (!words.length) return [];
  const textWords = words.filter((w) => !numbers.some((n) => normalise(n).split(" ").includes(w)));
  return sortEntries(
    entries.filter((entry) => {
      const text = entryText(entry, categories);
      return (
        textWords.every((w) => text.includes(w)) &&
        numbers.every((n) => amountMatches(entry.amount, n) || text.includes(normalise(n)))
      );
    }),
  );
};
