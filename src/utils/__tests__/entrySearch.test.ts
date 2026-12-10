import { describe, expect, it } from "vite-plus/test";
import type { LedgerCategory, LedgerEntry } from "@/types/ledger";
import { INCOME_CATEGORY } from "@/utils/ledger";
import {
  buildQuery,
  EMPTY_FIELDS,
  fieldsFromQuery,
  parseQuery,
  searchCategoryOptions,
  searchEntries,
  searchLog,
  usesOperators,
} from "../entrySearch";

const CATEGORIES: LedgerCategory[] = [
  { id: "food", name: "Groceries", order: 0 },
  { id: "fun", name: "Fun", order: 1 },
];

let n = 0;
const entry = (over: Partial<LedgerEntry>): LedgerEntry =>
  ({
    id: `e${++n}`,
    amount: 10,
    currency: "CAD",
    categoryId: "food",
    date: "2026-12-01",
    month: "2026-12",
    authorUid: "u1",
    authorName: "Sam",
    ...over,
  }) as LedgerEntry;

const ENTRIES = [
  entry({ id: "coffee", note: "Café latte", amount: 4.5, categoryId: "fun", date: "2026-11-02" }),
  entry({ id: "shoes", note: "New shoes", amount: 120, date: "2025-03-10", authorName: "Ana" }),
  entry({ id: "veg", note: "Veg box", amount: 12, date: "2026-12-03" }),
  entry({ id: "veg2", amount: 12.75, date: "2026-12-02", currency: "JPY" }),
  entry({ id: "pay", note: "Pay", kind: "credit", categoryId: INCOME_CATEGORY, amount: 2000 }),
];

const ids = (q: string) => searchEntries(ENTRIES, CATEGORIES, q).map((e) => e.id);

describe("searchEntries", () => {
  it("finds notes across months and years, newest first", () => {
    expect(ids("shoes")).toEqual(["shoes"]);
    expect(ids("e")).toEqual(["veg", "veg2", "pay", "coffee", "shoes"]);
  });

  it("ignores case and accents", () => {
    expect(ids("CAFE")).toEqual(["coffee"]);
  });

  it("matches the category's name, who logged it, and the currency", () => {
    expect(ids("groceries")).toEqual(["veg", "veg2", "shoes"]);
    expect(ids("ana")).toEqual(["shoes"]);
    expect(ids("jpy")).toEqual(["veg2"]);
    expect(ids("income")).toEqual(["pay"]);
  });

  it("needs every word to match", () => {
    expect(ids("veg groceries")).toEqual(["veg"]);
    expect(ids("veg fun")).toEqual([]);
  });

  it("matches amounts: whole numbers include their cents", () => {
    expect(ids("12")).toEqual(["veg", "veg2"]);
    expect(ids("12.7")).toEqual(["veg2"]);
    expect(ids("4,50")).toEqual(["coffee"]);
    expect(ids("12 box")).toEqual(["veg"]);
  });

  it("finds money in as received", () => {
    expect(ids("received")).toEqual(["pay"]);
  });

  it("matches nothing for an empty query", () => {
    expect(ids("   ")).toEqual([]);
  });

  describe("operators", () => {
    it("OR and | take either side; lowercase or is a word", () => {
      expect(ids("latte OR shoes")).toEqual(["coffee", "shoes"]);
      expect(ids("box | pay")).toEqual(["veg", "pay"]);
      expect(ids("latte or shoes")).toEqual([]);
    });

    it("NOT and a leading - leave matches out", () => {
      expect(ids("groceries -shoes")).toEqual(["veg", "veg2"]);
      expect(ids("groceries NOT jpy")).toEqual(["veg", "shoes"]);
      expect(ids("-(groceries OR fun)")).toEqual(["pay"]);
    });

    it("a query of only exclusions finds everything else", () => {
      expect(ids("-groceries")).toEqual(["pay", "coffee"]);
    });

    it("-12 leaves out the amount 12, cents included", () => {
      expect(ids("groceries -12")).toEqual(["shoes"]);
    });

    it("a - inside a word still joins its two halves", () => {
      expect(ids("veg-box")).toEqual(["veg"]);
      expect(ids("new-shoes")).toEqual(["shoes"]);
    });

    it("groups with ( ); NOT binds tighter than AND, AND tighter than OR", () => {
      expect(ids("(latte OR shoes) -ana")).toEqual(["coffee"]);
      expect(ids("veg box OR latte")).toEqual(["veg", "coffee"]);
      expect(ids("groceries (box OR jpy)")).toEqual(["veg", "veg2"]);
      expect(ids("groceries AND ana")).toEqual(["shoes"]);
    });

    it("a phrase is words together and in order, inside one field", () => {
      expect(ids('"veg box"')).toEqual(["veg"]);
      expect(ids('"box veg"')).toEqual([]);
      expect(ids('"veg bo"')).toEqual(["veg"]);
      // The note ends in "box" and the category starts with "groceries".
      expect(ids("box groceries")).toEqual(["veg"]);
      expect(ids('"box groceries"')).toEqual([]);
      expect(ids("“cafe latte”")).toEqual(["coffee"]);
    });

    it("forgives a broken query instead of finding nothing", () => {
      expect(ids("(latte")).toEqual(["coffee"]);
      expect(ids('"veg box')).toEqual(["veg"]);
      expect(ids("OR latte")).toEqual(["coffee"]);
      expect(ids("latte OR")).toEqual(["coffee"]);
      expect(ids("latte OR OR shoes")).toEqual(["coffee", "shoes"]);
      expect(ids("latte) cafe")).toEqual(["coffee"]);
      expect(ids("latte -")).toEqual(["coffee"]);
      expect(ids("latte NOT")).toEqual(["coffee"]);
    });

    it("finds nothing when there's nothing to look for", () => {
      for (const q of ["OR", ")", "()", '""', "-", "NOT", "| |"]) expect(ids(q)).toEqual([]);
    });
  });

  describe("parseQuery", () => {
    it("reads precedence and groups", () => {
      expect(parseQuery("a b OR -c")).toEqual({
        kind: "or",
        qs: [
          {
            kind: "and",
            qs: [
              { kind: "term", raw: "a" },
              { kind: "term", raw: "b" },
            ],
          },
          { kind: "not", q: { kind: "term", raw: "c" } },
        ],
      });
      expect(parseQuery('("Veg Box")')).toEqual({
        kind: "phrase",
        words: "veg box",
        raw: "Veg Box",
      });
      expect(parseQuery("  ")).toBeNull();
    });
  });

  describe("usesOperators", () => {
    it("is true only for OR, NOT, - or a phrase", () => {
      expect(usesOperators("veg box")).toBe(false);
      expect(usesOperators("new-york or 12")).toBe(false);
      expect(usesOperators("(veg box)")).toBe(false);
      expect(usesOperators("veg OR box")).toBe(true);
      expect(usesOperators("veg -box")).toBe(true);
      expect(usesOperators('"veg box"')).toBe(true);
    });
  });

  describe("the advanced form", () => {
    const form = (over: Partial<typeof EMPTY_FIELDS>) => ({ ...EMPTY_FIELDS, ...over });

    it("writes each box in the search's own operators", () => {
      expect(
        buildQuery(
          form({ all: "veg  box", phrase: "Café latte", any: "tea juice", none: "rent bills" }),
        ),
      ).toBe('veg box "Café latte" (tea OR juice) -rent -bills');
      expect(buildQuery(form({ any: "tea" }))).toBe("tea");
      expect(buildQuery(EMPTY_FIELDS)).toBe("");
    });

    it("keeps what's typed in a box from turning into operators", () => {
      expect(buildQuery(form({ all: 'OR -x (y) "z" a|b' }))).toBe("or x y z a b");
      expect(buildQuery(form({ phrase: '"veg box"' }))).toBe('"veg box"');
    });

    it("finds what the form says", () => {
      expect(ids(buildQuery(form({ any: "latte shoes", none: "ana" })))).toEqual(["coffee"]);
      expect(ids(buildQuery(form({ all: "groceries", phrase: "veg box" })))).toEqual(["veg"]);
    });

    it("reads a typed query back into the form", () => {
      expect(fieldsFromQuery('veg "Café latte" (tea OR juice) -rent box')).toEqual({
        all: "veg box",
        phrase: "Café latte",
        any: "tea juice",
        none: "rent",
      });
      expect(fieldsFromQuery("tea | juice")).toEqual(form({ any: "tea juice" }));
      expect(fieldsFromQuery("")).toEqual(EMPTY_FIELDS);
      const round = form({ all: "a b", phrase: "c d", any: "e f", none: "g" });
      expect(fieldsFromQuery(buildQuery(round))).toEqual(round);
    });

    it("gives up on what the form can't show", () => {
      expect(fieldsFromQuery('"a" "b"')).toBeNull();
      expect(fieldsFromQuery("(a OR b) (c OR d)")).toBeNull();
      expect(fieldsFromQuery("a b OR c")).toBeNull();
      expect(fieldsFromQuery("-(a OR b)")).toBeNull();
      expect(fieldsFromQuery('-"a b"')).toBeNull();
    });
  });
});

describe("searchLog", () => {
  const log = (query: string, categoryId?: string) =>
    searchLog(ENTRIES, CATEGORIES, { query, categoryId }).map((e) => e.id);

  it("lists all of a category when no words are typed, newest first", () => {
    expect(log("", "food")).toEqual(["veg", "veg2", "shoes"]);
    expect(log("  ", "fun")).toEqual(["coffee"]);
  });

  it("narrows the words' matches to the category", () => {
    expect(log("veg")).toEqual(["veg"]);
    expect(log("12", "food")).toEqual(["veg", "veg2"]);
    expect(log("latte", "food")).toEqual([]);
  });

  it("finds nothing with neither words nor a category", () => {
    expect(log("")).toEqual([]);
  });

  it("finds income by its category", () => {
    expect(log("", INCOME_CATEGORY)).toEqual(["pay"]);
  });
});

describe("searchCategoryOptions", () => {
  const names = (cats: LedgerCategory[], entries: LedgerEntry[]) =>
    searchCategoryOptions(cats, entries).map((c) => c.name);

  it("lists the log's categories, then income and archived ones still in use", () => {
    const cats: LedgerCategory[] = [
      ...CATEGORIES,
      { id: "old", name: "Old", order: 2, archived: true },
      { id: "gone", name: "Gone", order: 3, archived: true },
    ];
    expect(names(cats, [...ENTRIES, entry({ categoryId: "old" })])).toEqual([
      "Groceries",
      "Fun",
      "Income",
      "Old",
    ]);
  });

  it("leaves out linked sublog lines, which hold no entries", () => {
    const cats: LedgerCategory[] = [
      ...CATEGORIES,
      { id: "sub", name: "Coffee fund", order: 2, sublog: { linkId: "l1" } },
    ];
    expect(names(cats, [])).toEqual(["Groceries", "Fun"]);
  });

  it("names a category no list knows as uncategorised", () => {
    expect(names(CATEGORIES, [entry({ categoryId: "lost" })])).toEqual([
      "Groceries",
      "Fun",
      "Uncategorised",
    ]);
  });
});
