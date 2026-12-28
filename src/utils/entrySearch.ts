import type { LedgerCategory, LedgerEntry } from "@/types/ledger";
import { entryCategories, INCOME_CATEGORY, resolveCategory, sortCategories } from "@/utils/ledger";
import { sortEntries } from "@/utils/ledgerEntries";
import { entryMatches, parseQuery } from "../../functions/src/entrySearchPlan";
import type { Query } from "../../functions/src/entrySearchPlan";

export { parseQuery, usesOperators } from "../../functions/src/entrySearchPlan";
export type { Query } from "../../functions/src/entrySearchPlan";

/**
 * A log's entries that match `query`, newest first. A word matches the note, the
 * category's name, who logged it, the currency, "received" for money in, or, when it's a
 * number, the amount. Words side by side must all match; see parseQuery for OR, NOT, `-`,
 * `( )` and "phrases". A query with nothing to look for matches nothing.
 */
export const searchEntries = <T extends LedgerEntry>(
  entries: ReadonlyArray<T>,
  categories: ReadonlyArray<LedgerCategory>,
  query: string,
): T[] => {
  const parsed = parseQuery(query);
  if (!parsed) return [];
  return sortEntries(
    entries.filter((entry) =>
      entryMatches(parsed, entry, resolveCategory(entry.categoryId, categories).name),
    ),
  );
};

/** The advanced search form: each box is one way of combining words. */
export type AdvancedFields = {
  /** Every one of these words. */
  all: string;
  /** These words together, in this order. */
  phrase: string;
  /** At least one of these words. */
  any: string;
  /** None of these words. */
  none: string;
};

export const EMPTY_FIELDS: AdvancedFields = { all: "", phrase: "", any: "", none: "" };

/**
 * A box's words, safe to write into a query: quotes, brackets and | become spaces, a
 * leading - is dropped, and OR / AND / NOT are written lowercase so they stay words.
 */
const plainWords = (box: string): string[] =>
  box
    .replace(/["“”()|]/g, " ")
    .split(/\s+/)
    .map((w) => w.replace(/^-+/, ""))
    .map((w) => (w === "OR" || w === "AND" || w === "NOT" ? w.toLowerCase() : w))
    .filter(Boolean);

/**
 * The query the advanced form stands for, written in the search's own operators, so the
 * search box shows how to type it: `veg "cafe latte" (tea OR juice) -rent`.
 */
export const buildQuery = (fields: AdvancedFields): string => {
  const any = plainWords(fields.any);
  const phrase = fields.phrase.replace(/["“”]/g, " ").replace(/\s+/g, " ").trim();
  return [
    ...plainWords(fields.all),
    phrase && `"${phrase}"`,
    any.length > 1 ? `(${any.join(" OR ")})` : (any[0] ?? ""),
    ...plainWords(fields.none).map((w) => `-${w}`),
  ]
    .filter(Boolean)
    .join(" ");
};

/**
 * The advanced form for a typed query, or null when the form can't show it: more than one
 * phrase or OR group, an OR inside a group, NOT on a group or a phrase. An empty query is
 * the empty form.
 */
export const fieldsFromQuery = (query: string): AdvancedFields | null => {
  const parsed = parseQuery(query);
  if (!parsed) return { ...EMPTY_FIELDS };
  const parts = parsed.kind === "and" ? parsed.qs : [parsed];
  const all: string[] = [];
  const none: string[] = [];
  let phrase: string | null = null;
  let any: string[] | null = null;
  for (const part of parts) {
    if (part.kind === "term") all.push(part.raw);
    else if (part.kind === "not" && part.q.kind === "term") none.push(part.q.raw);
    else if (part.kind === "phrase" && phrase === null) phrase = part.raw;
    else if (
      part.kind === "or" &&
      any === null &&
      part.qs.every((q): q is Extract<Query, { kind: "term" }> => q.kind === "term")
    )
      any = part.qs.map((q) => q.raw);
    else return null;
  }
  return {
    all: all.join(" "),
    phrase: phrase ?? "",
    any: (any ?? []).join(" "),
    none: none.join(" "),
  };
};

/**
 * The categories a search can be narrowed to: the log's own (as the add form lists them,
 * linked sublog lines left out), then Income and any archived or unknown category that
 * entries still sit in, so every entry can be found by its category.
 */
export const searchCategoryOptions = (
  categories: ReadonlyArray<LedgerCategory>,
  entries: ReadonlyArray<LedgerEntry>,
): LedgerCategory[] => {
  const options = entryCategories(categories);
  const listed = new Set(options.map((c) => c.id));
  const others = new Map<string, LedgerCategory>();
  for (const { categoryId } of entries) {
    if (!listed.has(categoryId) && !others.has(categoryId))
      others.set(categoryId, resolveCategory(categoryId, categories));
  }
  const income = others.get(INCOME_CATEGORY);
  others.delete(INCOME_CATEGORY);
  return [...options, ...(income ? [income] : []), ...sortCategories([...others.values()])];
};

/**
 * A log search: the entries that match the words (see searchEntries), in the category
 * when one is picked, newest first. A category with no words lists all of it; no words
 * and no category is nothing yet.
 */
export const searchLog = <T extends LedgerEntry>(
  entries: ReadonlyArray<T>,
  categories: ReadonlyArray<LedgerCategory>,
  { query, categoryId }: { query: string; categoryId?: string },
): T[] => {
  const inCategory = categoryId ? entries.filter((e) => e.categoryId === categoryId) : entries;
  if (parseQuery(query)) return searchEntries(inCategory, categories, query);
  return categoryId ? sortEntries(inCategory) : [];
};
