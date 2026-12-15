import { describe, it, expect, beforeEach } from "vite-plus/test";
import { LedgerCategory } from "@/types/ledger";
import {
  INCOME,
  SKIP,
  initialMapping,
  loanTarget,
  loanWith,
  mapRows,
  mappedKinds,
  previewByMonth,
  readSavedMapping,
  readSavedShared,
  saveMapping,
  saveShared,
  sourceCategories,
  splitChecked,
  splittableSources,
} from "../plan";
import { ImportRow } from "../types";

const row = (overrides: Partial<ImportRow> = {}): ImportRow => ({
  externalId: "x",
  date: "2024-11-03",
  amount: 100,
  currency: "JPY",
  sourceCategory: "食費",
  ...overrides,
});

const categories: LedgerCategory[] = [
  { id: "food", name: "Food", order: 0 },
  { id: "fun", name: "fun", order: 1 },
  { id: "old", name: "Old", order: 2, archived: true },
];

describe("sourceCategories", () => {
  it("counts rows per category, most first, ties by name", () => {
    expect(
      sourceCategories([
        row({ sourceCategory: "b" }),
        row({ sourceCategory: "a" }),
        row({ sourceCategory: "c", flow: "in" }),
        row({ sourceCategory: "c" }),
      ]),
    ).toEqual([
      { name: "c", count: 2, moneyIn: 1 },
      { name: "a", count: 1, moneyIn: 0 },
      { name: "b", count: 1, moneyIn: 0 },
    ]);
  });
});

describe("initialMapping", () => {
  const sources = [
    { name: "FOOD", count: 1, moneyIn: 0 },
    { name: "Fun", count: 1, moneyIn: 0 },
    { name: "Old", count: 1, moneyIn: 0 },
    { name: "Rent", count: 1, moneyIn: 0 },
  ];

  it("matches names ignoring case and skips the rest (including archived)", () => {
    expect(initialMapping(sources, categories)).toEqual({
      FOOD: "food",
      Fun: "fun",
      Old: SKIP,
      Rent: SKIP,
    });
  });

  it("prefers a saved choice, including a saved skip, while it's still active", () => {
    expect(
      initialMapping(sources, categories, { FOOD: SKIP, Rent: "fun", Old: "old", Fun: "gone" }),
    ).toEqual({ FOOD: SKIP, Fun: "fun", Old: SKIP, Rent: "fun" });
  });

  it("keeps saved income only for money in, and loans only with people still offered", () => {
    const more = [
      { name: "Salary", count: 2, moneyIn: 2 },
      { name: "Mixed", count: 2, moneyIn: 1 },
      { name: "transfer: Bo", count: 1, moneyIn: 0 },
      { name: "transfer: Old", count: 1, moneyIn: 0 },
    ];
    expect(
      initialMapping(
        more,
        categories,
        {
          Salary: INCOME,
          Mixed: INCOME,
          "transfer: Bo": loanTarget("bo"),
          "transfer: Old": loanTarget("gone"),
        },
        ["bo"],
      ),
    ).toEqual({
      Salary: INCOME,
      Mixed: SKIP,
      "transfer: Bo": loanTarget("bo"),
      "transfer: Old": SKIP,
    });
  });

  it("never puts a transfer into a category by its name, but keeps a saved choice", () => {
    const transfers = [
      { name: "fun", count: 1, moneyIn: 0, transfer: true as const },
      { name: "food", count: 1, moneyIn: 0, transfer: true as const },
    ];
    expect(initialMapping(transfers, categories, { food: "food" })).toEqual({
      fun: SKIP,
      food: "food",
    });
  });

  it("never puts a source that is all money in into a category by itself", () => {
    const sources = [
      { name: "Food", count: 1, moneyIn: 1 },
      { name: "fun", count: 2, moneyIn: 2 },
      { name: "Mixed", count: 2, moneyIn: 1 },
    ];
    // "Food" matches a category by name, "fun" was mapped before money in was imported.
    expect(initialMapping(sources, categories, { fun: "fun", Mixed: "food" })).toEqual({
      Food: SKIP,
      fun: SKIP,
      Mixed: "food",
    });
  });
});

describe("loan targets", () => {
  it("round-trip a person's id and aren't anything else", () => {
    expect(loanWith(loanTarget("p-mum"))).toBe("p-mum");
    expect(loanWith("food")).toBeUndefined();
    expect(loanWith(INCOME)).toBeUndefined();
    expect(loanWith(loanTarget(""))).toBeUndefined();
  });
});

describe("mapRows", () => {
  it("swaps the source category for the mapped id and drops skipped rows", () => {
    expect(
      mapRows([row({ sourceCategory: "a", note: "n" }), row({ sourceCategory: "b" })], {
        a: "food",
        b: SKIP,
      }),
    ).toEqual([
      {
        externalId: "x",
        date: "2024-11-03",
        amount: 100,
        currency: "JPY",
        note: "n",
        categoryId: "food",
      },
    ]);
  });

  it("drops rows whose category isn't in the mapping", () => {
    expect(mapRows([row({ sourceCategory: "?" })], {})).toEqual([]);
  });

  it("turns money in into refunds, income or paybacks, and money out into loans", () => {
    const rows = [
      row({ externalId: "refund", flow: "in" }),
      row({ externalId: "salary", sourceCategory: "pay", flow: "in" }),
      row({ externalId: "odd", sourceCategory: "pay" }),
      row({ externalId: "lent", sourceCategory: "bo" }),
      row({ externalId: "back", sourceCategory: "bo", flow: "in" }),
    ];
    const mapped = mapRows(
      rows,
      { 食費: "food", pay: INCOME, bo: loanTarget("bo") },
      new Set(), // nothing shared: category rows are mine, the rest never are
    );
    expect(mapped.map((r) => [r.externalId, r.categoryId, r.with, r.mine, r.flow])).toEqual([
      ["refund", "food", undefined, true, "in"],
      ["salary", "__income", undefined, undefined, "in"],
      ["lent", "__payments", "bo", undefined, undefined],
      ["back", "__payments", "bo", undefined, "in"],
    ]);
    expect(mappedKinds(mapped)).toEqual({ refunds: 1, income: 1, payments: 2 });
  });
});

describe("previewByMonth", () => {
  it("groups by month, oldest first, totalling per currency", () => {
    const mapped = mapRows(
      [
        row({ date: "2024-12-01", amount: 5, currency: "CAD" }),
        row({ date: "2024-11-03", amount: 100 }),
        row({ date: "2024-11-20", amount: 250 }),
        row({ date: "2024-12-02", amount: 300 }),
      ],
      { 食費: "food" },
    );
    expect(previewByMonth(mapped)).toEqual([
      { month: "2024-11", count: 2, totals: { JPY: 350 } },
      { month: "2024-12", count: 2, totals: { CAD: 5, JPY: 300 } },
    ]);
  });

  it("totals spending only, counting refunds and loans", () => {
    const mapped = mapRows(
      [
        row({ amount: 100 }),
        row({ amount: 30, flow: "in" }),
        row({ amount: 500, sourceCategory: "bo" }),
      ],
      { 食費: "food", bo: loanTarget("bo") },
    );
    expect(previewByMonth(mapped)).toEqual([{ month: "2024-11", count: 3, totals: { JPY: 100 } }]);
  });
});

describe("saved mappings", () => {
  beforeEach(() => window.localStorage.clear());

  it("round-trip per ledger and source", () => {
    saveMapping("L1", "ynab", { a: "food", b: SKIP });
    expect(readSavedMapping("L1", "ynab")).toEqual({ a: "food", b: SKIP });
    expect(readSavedMapping("L1", "moneyforward")).toEqual({});
    expect(readSavedMapping("L2", "ynab")).toEqual({});
  });

  it("ignore junk", () => {
    window.localStorage.setItem("ML__importMapping_L1_ynab", '{"a":1,"b":"fun"}');
    expect(readSavedMapping("L1", "ynab")).toEqual({ b: "fun" });
    window.localStorage.setItem("ML__importMapping_L1_ynab", "not json");
    expect(readSavedMapping("L1", "ynab")).toEqual({});
  });
});

describe("split with the log", () => {
  beforeEach(() => window.localStorage.clear());

  const rows = [
    row({ externalId: "1", sourceCategory: "食費", date: "2024-11-03" }),
    row({ externalId: "2", sourceCategory: "趣味", date: "2024-10-30" }),
    row({ externalId: "3", sourceCategory: "skipped", date: "2024-11-05" }),
    row({ externalId: "4", sourceCategory: "食費", date: "2024-10-01" }),
  ];
  const mapping = { 食費: "food", 趣味: "fun", skipped: SKIP };

  it("marks rows outside the shared categories as mine, only when splitting", () => {
    expect(mapRows(rows, mapping, new Set(["食費"])).map((r) => [r.externalId, r.mine])).toEqual([
      ["1", undefined],
      ["2", true],
      ["4", undefined],
    ]);
    expect(mapRows(rows, mapping).some((r) => r.mine)).toBe(false);
  });

  it("asks only about imported categories with rows from split from on", () => {
    const sources = sourceCategories(rows);
    expect(splittableSources(sources, rows, mapping, "2024-11-01")).toEqual([
      { name: "食費", count: 1, moneyIn: 0 },
    ]);
    expect(splittableSources(sources, rows, mapping, undefined)).toEqual([
      { name: "食費", count: 2, moneyIn: 0 },
      { name: "趣味", count: 1, moneyIn: 0 },
    ]);
  });

  it("remembers the shared categories per ledger and source, ignoring junk", () => {
    saveShared("L1", "ynab", new Set(["b", "a"]));
    expect(window.localStorage.getItem("ML__importShared_L1_ynab")).toBe('["a","b"]');
    expect(readSavedShared("L1", "ynab")).toEqual(new Set(["a", "b"]));
    expect(readSavedShared("L1", "moneyforward")).toEqual(new Set());
    window.localStorage.setItem("ML__importShared_L1_ynab", '["a",1]');
    expect(readSavedShared("L1", "ynab")).toEqual(new Set(["a"]));
    window.localStorage.setItem("ML__importShared_L1_ynab", '{"a":true}');
    expect(readSavedShared("L1", "ynab")).toEqual(new Set());
  });
});

describe("splitChecked", () => {
  const rows = [row({ externalId: "a" }), row({ externalId: "b" }), row({ externalId: "c" })];

  it("drops rows imported before and holds back flagged ones until included", () => {
    const check = {
      alreadyImported: new Set(["a"]),
      possibleDuplicates: { c: { entryId: "e1" } },
      moneyIn: true,
    };
    const held = splitChecked(rows, check, new Set());
    expect(held.alreadyImported).toBe(1);
    expect(held.fresh.map((r) => r.externalId)).toEqual(["b", "c"]);
    expect(held.flagged.map((r) => r.externalId)).toEqual(["c"]);
    expect(held.toImport.map((r) => r.externalId)).toEqual(["b"]);

    expect(splitChecked(rows, check, new Set(["c"])).toImport.map((r) => r.externalId)).toEqual([
      "b",
      "c",
    ]);
  });

  it("lets everything through without a check", () => {
    const split = splitChecked(rows, undefined, new Set());
    expect(split).toMatchObject({ alreadyImported: 0, flagged: [] });
    expect(split.toImport).toHaveLength(3);
  });
});
