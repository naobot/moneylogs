import type { LedgerCategory, LedgerEntry } from "@/types/ledger";
import { normaliseText as normalise } from "@/utils/normaliseText";
import { entryCategories, INCOME_CATEGORY, resolveCategory, sortCategories } from "@/utils/ledger";
import { sortEntries } from "@/utils/ledgerEntries";

/** A number as typed: digits, maybe a decimal part ("12", "4.5", "4,50"). */
const NUMBER_RE = /^\d+(?:[.,]\d+)?$/;

/**
 * A parsed search. A term is one typed word (`raw` as typed, for the amount rule); a phrase
 * is quoted words (`words` normalised, `raw` as typed) that have to sit together in one field.
 */
export type Query =
  | { kind: "term"; raw: string }
  | { kind: "phrase"; words: string; raw: string }
  | { kind: "not"; q: Query }
  | { kind: "and" | "or"; qs: Query[] };

type Token =
  | { t: "(" | ")" | "or" | "and" | "not" }
  | { t: "term"; text: string }
  | { t: "phrase"; text: string };

/** Characters that end a bare word. */
const BREAK = /[\s()"“”|]/;
const QUOTES = /["“”]/;

/**
 * The query's tokens. Case matters only for the operator words: `OR`, `AND` and `NOT` are
 * operators, `or` is a word. A `-` negates only at the start of a word, so "new-york" is
 * still one word; `|` is OR. An unclosed quote runs to the end.
 */
const tokenize = (query: string): Token[] => {
  const tokens: Token[] = [];
  let i = 0;
  while (i < query.length) {
    const c = query[i];
    if (/\s/.test(c)) {
      i++;
    } else if (c === "(" || c === ")") {
      tokens.push({ t: c });
      i++;
    } else if (c === "|") {
      tokens.push({ t: "or" });
      i++;
    } else if (QUOTES.test(c)) {
      let end = i + 1;
      while (end < query.length && !QUOTES.test(query[end])) end++;
      tokens.push({ t: "phrase", text: query.slice(i + 1, end) });
      i = end + 1;
    } else if (c === "-" && i + 1 < query.length && !/\s/.test(query[i + 1])) {
      tokens.push({ t: "not" });
      i++;
    } else {
      let end = i;
      while (end < query.length && !BREAK.test(query[end])) end++;
      const word = query.slice(i, end);
      if (word === "OR") tokens.push({ t: "or" });
      else if (word === "AND") tokens.push({ t: "and" });
      else if (word === "NOT") tokens.push({ t: "not" });
      else tokens.push({ t: "term", text: word });
      i = end;
    }
  }
  return tokens;
};

/** A list of parts as one query: none is nothing, one is itself. */
const combine = (kind: "and" | "or", qs: Query[]): Query | null =>
  qs.length === 0 ? null : qs.length === 1 ? qs[0] : { kind, qs };

/**
 * Parses a search into a query, or null when there's nothing to look for. It never throws:
 * an unclosed `(` closes at the end, and a stray `)`, a dangling `OR` or `NOT`, an empty
 * phrase or a word with nothing searchable in it (just "-") are left out.
 *
 * Words side by side must all match; `OR` (or `|`) takes either side; `NOT` (or a leading
 * `-`) leaves matches out; `( )` groups; `"…"` is a phrase. NOT binds tightest, then AND,
 * then OR: `coffee tea OR juice` is `(coffee tea) OR juice`.
 */
export const parseQuery = (query: string): Query | null => {
  const tokens = tokenize(query);
  let pos = 0;

  // or := and (OR and)*
  const parseOr = (): Query | null => {
    const parts: Query[] = [];
    while (pos < tokens.length && tokens[pos].t !== ")") {
      if (tokens[pos].t === "or") {
        pos++;
        continue;
      }
      const part = parseAnd();
      if (part) parts.push(part);
    }
    return combine("or", parts);
  };

  // and := unary+, side by side or with AND, up to an OR or a closing paren.
  const parseAnd = (): Query | null => {
    const parts: Query[] = [];
    while (pos < tokens.length && tokens[pos].t !== "or" && tokens[pos].t !== ")") {
      if (tokens[pos].t === "and") {
        pos++;
        continue;
      }
      const part = parseUnary();
      if (part) parts.push(part);
    }
    return combine("and", parts);
  };

  // unary := NOT unary | primary. A NOT with nothing after it is dropped.
  const parseUnary = (): Query | null => {
    const token = tokens[pos];
    if (token.t === "not") {
      pos++;
      if (pos >= tokens.length || ["or", "and", ")"].includes(tokens[pos].t)) return null;
      const q = parseUnary();
      return q ? { kind: "not", q } : null;
    }
    pos++;
    if (token.t === "(") {
      const q = parseOr();
      if (tokens[pos]?.t === ")") pos++;
      return q;
    }
    if (token.t === "phrase") {
      const words = normalise(token.text);
      return words ? { kind: "phrase", words, raw: token.text.trim() } : null;
    }
    if (token.t === "term") {
      return normalise(token.text) || NUMBER_RE.test(token.text)
        ? { kind: "term", raw: token.text }
        : null;
    }
    return null;
  };

  const parts: Query[] = [];
  while (pos < tokens.length) {
    // A stray closing paren ends nothing: skip it and read on.
    if (tokens[pos].t === ")") {
      pos++;
      continue;
    }
    const q = parseOr();
    if (q) parts.push(q);
  }
  // Text either side of a stray `)` still has to match, as if it weren't there.
  return combine("and", parts);
};

/** Whether a search uses anything beyond plain words: OR, NOT or -, or a "phrase". */
export const usesOperators = (query: string): boolean => {
  const has = (q: Query | null): boolean =>
    !!q &&
    (q.kind === "or" ||
      q.kind === "not" ||
      q.kind === "phrase" ||
      (q.kind === "and" && q.qs.some(has)));
  return has(parseQuery(query));
};

/** An entry as matched: its searchable fields, normalised, and its amount. */
type Subject = { fields: string[]; text: string; amount: number };

/** What a word of the query is matched against, besides the amount. */
const subject = (entry: LedgerEntry, categories: ReadonlyArray<LedgerCategory>): Subject => {
  const fields = [
    entry.note ?? "",
    resolveCategory(entry.categoryId, categories).name,
    entry.authorName ?? "",
    entry.currency,
    // Money in can be found by how the form puts it.
    entry.kind === "credit" ? "received" : "",
  ]
    .map(normalise)
    .filter(Boolean);
  return { fields, text: fields.join(" "), amount: entry.amount };
};

/** "12" finds 12 and 12.50; "12.5" finds 12.5 and 12.55 (not 125); "4,50" finds 4.5. */
const amountMatches = (amount: number, word: string): boolean => {
  const typed = word.replace(",", ".");
  const shown = String(amount);
  if (shown === typed) return true;
  if (!typed.includes(".")) return Math.floor(amount) === Number(typed);
  return Number(typed) === amount || shown.startsWith(typed);
};

const matches = (q: Query, s: Subject): boolean => {
  switch (q.kind) {
    case "term": {
      // A number is the amount, or else text ("4.5" in a note). Otherwise every piece of
      // the word: normalise() splits "new-york" into two, which each have to be there.
      if (NUMBER_RE.test(q.raw) && amountMatches(s.amount, q.raw)) return true;
      const words = normalise(q.raw).split(" ").filter(Boolean);
      return NUMBER_RE.test(q.raw)
        ? s.text.includes(normalise(q.raw))
        : words.every((w) => s.text.includes(w));
    }
    case "phrase":
      // Together and in order, inside one field: a phrase doesn't run from the note on
      // into the category. Like a word, it can end mid-word ("veg bo" finds "veg box").
      return s.fields.some((f) => f.includes(q.words));
    case "not":
      return !matches(q.q, s);
    case "and":
      return q.qs.every((part) => matches(part, s));
    case "or":
      return q.qs.some((part) => matches(part, s));
  }
};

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
  return sortEntries(entries.filter((entry) => matches(parsed, subject(entry, categories))));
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
