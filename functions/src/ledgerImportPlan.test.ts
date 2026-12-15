import { describe, it, expect } from "vite-plus/test";
import {
  MAX_IMPORT_ROWS,
  existingFlow,
  findPossibleDuplicates,
  importCounterparts,
  importEntryFields,
  parseCheckRows,
  importEntryId,
  importMonths,
  importSplitStamp,
  isImportCreate,
  parseImportRequest,
  parseImportRows,
} from "./ledgerImportPlan";

const row = (overrides: Record<string, unknown> = {}) => ({
  externalId: "mf:abc",
  date: "2024-11-03",
  amount: 1280,
  currency: "JPY",
  categoryId: "food",
  note: "ローソン",
  ...overrides,
});

describe("parseImportRequest", () => {
  it("accepts a known source, a plain ledger id and some rows", () => {
    expect(parseImportRequest({ ledgerId: "L1", source: "ynab", rows: [row()] })).toEqual({
      ledgerId: "L1",
      source: "ynab",
      rows: [row()],
    });
  });

  it("rejects bad shapes with a message", () => {
    expect(parseImportRequest(null)).toBeTypeOf("string");
    expect(parseImportRequest({ ledgerId: "a/b", source: "ynab", rows: [row()] })).toBeTypeOf(
      "string",
    );
    expect(parseImportRequest({ ledgerId: "L1", source: "mint", rows: [row()] })).toBeTypeOf(
      "string",
    );
    expect(parseImportRequest({ ledgerId: "L1", source: "ynab", rows: [] })).toBeTypeOf("string");
    expect(
      parseImportRequest({
        ledgerId: "L1",
        source: "ynab",
        rows: Array.from({ length: MAX_IMPORT_ROWS + 1 }, () => row()),
      }),
    ).toBeTypeOf("string");
  });
});

describe("parseImportRows", () => {
  const categories = {
    categoryIds: new Set(["food", "fun"]),
    counterparts: new Set(["bo", "p-mum"]),
  };

  it("keeps valid rows, rounding amounts and trimming notes", () => {
    expect(parseImportRows([row({ amount: 4.505, note: "  latte " })], categories)).toEqual([
      row({ amount: 4.51, note: "latte" }),
    ]);
    expect(parseImportRows([row({ note: "  " })], categories)).toEqual([
      {
        externalId: "mf:abc",
        date: "2024-11-03",
        amount: 1280,
        currency: "JPY",
        categoryId: "food",
      },
    ]);
  });

  it.each([
    ["an unknown category", { categoryId: "rent" }],
    ["a zero amount", { amount: 0 }],
    ["a non-finite amount", { amount: Infinity }],
    ["an impossible date", { date: "2024-02-30" }],
    ["a malformed date", { date: "2024/11/03" }],
    ["a lowercase currency", { currency: "jpy" }],
    ["an over-long note", { note: "x".repeat(141) }],
    ["an empty external id", { externalId: "" }],
    ["a non-boolean mine", { mine: "yes" }],
    ["a flow flag (money in is a negative amount)", { flow: "in" }],
    ["income going out", { categoryId: "__income" }],
    ["a payment without anyone", { categoryId: "__payments" }],
    ["a payment with someone not in the log", { categoryId: "__payments", with: "zed" }],
    ["someone named on spending", { with: "bo" }],
  ])("rejects the whole batch for %s", (_label, overrides) => {
    expect(parseImportRows([row(), row(overrides)], categories)).toBe("Row 2 is invalid.");
  });

  it("takes money in as a negative amount: refunds, income and payments with the log's people", () => {
    const rows = [
      row({ amount: -1280 }),
      row({ amount: -1280, categoryId: "__income" }),
      row({ categoryId: "__payments", with: "bo" }),
      row({ amount: -1280, categoryId: "__payments", with: "p-mum" }),
    ];
    expect(parseImportRows(rows, categories)).toEqual([
      row({ flow: "in" }),
      row({ flow: "in", categoryId: "__income" }),
      row({ categoryId: "__payments", with: "bo" }),
      row({ flow: "in", categoryId: "__payments", with: "p-mum" }),
    ]);
  });

  it("takes no payments in a log without splitting", () => {
    expect(
      parseImportRows([row({ categoryId: "__payments", with: "bo" })], {
        ...categories,
        counterparts: new Set(),
      }),
    ).toBe("Row 1 is invalid.");
  });

  it("keeps mine only when it's true", () => {
    expect(parseImportRows([row({ mine: true })], categories)).toEqual([row({ mine: true })]);
    expect(parseImportRows([row({ mine: false })], categories)).toEqual([row()]);
  });
});

describe("importSplitStamp", () => {
  const log = {
    split: { on: true, since: "2024-11-01" },
    memberUids: ["me", "bo"],
    peopleIds: [],
  };
  const entry = (overrides: Record<string, unknown> = {}) => ({
    date: "2024-11-03",
    amount: 1280,
    currency: "JPY",
    categoryId: "food",
    authorUid: "me",
    ...overrides,
  });

  it("gives a shared row the log's default split", () => {
    expect(importSplitStamp(log, entry())).toEqual({
      split: { parts: { me: 1, bo: 1 }, mode: "default" },
    });
  });

  it("gives a mine row the importer alone", () => {
    expect(importSplitStamp(log, entry({ mine: true }))).toEqual({
      split: { parts: { me: 1 }, mode: "mine" },
    });
  });

  it("stamps nothing before split from, or without splitting", () => {
    expect(importSplitStamp(log, entry({ mine: true, date: "2024-10-31" }))).toEqual({});
    expect(importSplitStamp({ ...log, split: null }, entry({ mine: true }))).toEqual({});
  });

  it("stamps paused rows as paused, mine or not", () => {
    const paused = { ...log, split: { ...log.split, on: false } };
    expect(importSplitStamp(paused, entry({ mine: true }))).toEqual({
      split: { parts: { me: 1 }, mode: "paused" },
    });
  });
});

describe("importEntryId", () => {
  it("is deterministic, prefixed and safe as a doc id", () => {
    const id = importEntryId("moneyforward", "uid1", "mf:abc");
    expect(id).toBe(importEntryId("moneyforward", "uid1", "mf:abc"));
    expect(id).toMatch(/^imp_moneyforward_[0-9a-f]{40}$/);
  });

  it("differs per importer and per row", () => {
    const base = importEntryId("ynab", "uid1", "x");
    expect(importEntryId("ynab", "uid2", "x")).not.toBe(base);
    expect(importEntryId("ynab", "uid1", "y")).not.toBe(base);
  });
});

describe("importMonths", () => {
  it("lists each touched month once, sorted", () => {
    expect(
      importMonths([{ date: "2024-12-01" }, { date: "2024-11-30" }, { date: "2024-11-03" }]),
    ).toEqual(["2024-11", "2024-12"]);
  });
});

describe("isImportCreate", () => {
  it("is true only when an imported entry is first written", () => {
    expect(isImportCreate(undefined, { importBatchId: "b1" })).toBe(true);
    expect(isImportCreate({ importBatchId: "b1" }, { importBatchId: "b1" })).toBe(false);
    expect(isImportCreate(undefined, {})).toBe(false);
    expect(isImportCreate({ importBatchId: "b1" }, undefined)).toBe(false);
  });
});

describe("parseCheckRows", () => {
  it("needs no category or note, and rounds amounts", () => {
    expect(
      parseCheckRows([{ externalId: "a", date: "2024-11-03", amount: 4.505, currency: "CAD" }]),
    ).toEqual([{ externalId: "a", date: "2024-11-03", amount: 4.51, currency: "CAD" }]);
  });

  it("still rejects bad rows", () => {
    expect(parseCheckRows([row(), row({ amount: 0 })])).toBe("Row 2 is invalid.");
  });
});

describe("findPossibleDuplicates", () => {
  const incoming = (externalId: string, overrides: Record<string, unknown> = {}) => ({
    externalId,
    date: "2024-11-03",
    amount: 4.5,
    currency: "CAD",
    ...overrides,
  });
  const entry = (id: string, overrides: Record<string, unknown> = {}) => ({
    id,
    date: "2024-11-03",
    amount: 4.5,
    currency: "CAD",
    flow: "out" as const,
    ...overrides,
  });

  it("matches money in only with money in", () => {
    expect(
      findPossibleDuplicates(
        [incoming("in", { flow: "in" }), incoming("out")],
        [entry("payback", { flow: "in", authorName: "Bo" })],
        new Set(),
      ),
    ).toEqual({ in: { entryId: "payback", authorName: "Bo" } });
  });

  it("matches on day, currency and amount, with the entry's note and author", () => {
    expect(
      findPossibleDuplicates(
        [incoming("a")],
        [entry("e1", { note: "coffee", authorName: "Mina" })],
        new Set(),
      ),
    ).toEqual({ a: { entryId: "e1", note: "coffee", authorName: "Mina" } });
  });

  it("ignores entries that differ in any of the three", () => {
    expect(
      findPossibleDuplicates(
        [incoming("a")],
        [
          entry("day", { date: "2024-11-04" }),
          entry("currency", { currency: "JPY" }),
          entry("amount", { amount: 4.51 }),
        ],
        new Set(),
      ),
    ).toEqual({});
  });

  it("pairs one-to-one in file order, so a second identical purchase isn't hidden", () => {
    expect(
      findPossibleDuplicates([incoming("a"), incoming("b")], [entry("e1")], new Set()),
    ).toEqual({ a: { entryId: "e1" } });
  });

  it("never matches entries this file's earlier rows were imported as", () => {
    // Two identical coffees; the first was imported before (as imp1).
    expect(findPossibleDuplicates([incoming("b")], [entry("imp1")], new Set(["imp1"]))).toEqual({});
  });

  it("tolerates float noise in stored amounts", () => {
    expect(
      findPossibleDuplicates(
        [incoming("a", { amount: 0.3 })],
        [entry("e1", { amount: 0.1 + 0.2 })],
        new Set(),
      ),
    ).toEqual({ a: { entryId: "e1" } });
  });
});

describe("existingFlow", () => {
  it("reads spending as out and refunds and income as in", () => {
    expect(existingFlow({}, "me")).toBe("out");
    expect(existingFlow({ kind: "credit" }, "me")).toBe("in");
  });

  it("reads payments from the importer's side, and others' as nothing", () => {
    expect(existingFlow({ kind: "payment", from: "me", to: "bo" }, "me")).toBe("out");
    expect(existingFlow({ kind: "payment", from: "bo", to: "me" }, "me")).toBe("in");
    expect(existingFlow({ kind: "payment", from: "bo", to: "p-mum" }, "me")).toBeNull();
  });
});

describe("importCounterparts", () => {
  it("is the other members and people, while splitting is set up", () => {
    const ledger = {
      split: { on: false, since: "2024-11-01" },
      memberUids: ["me", "bo"],
      people: [
        { id: "p-mum", name: "Mum" },
        { id: "p-old", name: "Old", removed: true },
      ],
    };
    expect(importCounterparts(ledger, "me")).toEqual(new Set(["bo", "p-mum"]));
    expect(importCounterparts({ ...ledger, split: undefined }, "me")).toEqual(new Set());
  });
});

describe("importEntryFields", () => {
  const log = { split: { on: true, since: "2024-11-01" }, memberUids: ["me", "bo"], peopleIds: [] };
  const base = {
    externalId: "x",
    date: "2024-11-03",
    amount: 10,
    currency: "CAD",
    categoryId: "food",
  };

  it("writes spending with the log's split, or the importer's alone when mine", () => {
    expect(importEntryFields(log, base, "me")).toEqual({
      categoryId: "food",
      split: { parts: { me: 1, bo: 1 }, mode: "default" },
    });
    expect(importEntryFields(log, { ...base, mine: true }, "me")).toEqual({
      categoryId: "food",
      split: { parts: { me: 1 }, mode: "mine" },
    });
  });

  it("writes money in to a category as a refund, split the same way", () => {
    expect(importEntryFields(log, { ...base, flow: "in", mine: true }, "me")).toEqual({
      categoryId: "food",
      kind: "credit",
      split: { parts: { me: 1 }, mode: "mine" },
    });
  });

  it("writes income unsplit", () => {
    expect(importEntryFields(log, { ...base, flow: "in", categoryId: "__income" }, "me")).toEqual({
      categoryId: "__income",
      kind: "credit",
    });
  });

  it("writes payments from the importer for money out, to them for money in", () => {
    const payment = { ...base, categoryId: "__payments", with: "bo" };
    expect(importEntryFields(log, payment, "me")).toEqual({
      categoryId: "__payments",
      kind: "payment",
      from: "me",
      to: "bo",
    });
    expect(importEntryFields(log, { ...payment, flow: "in", mine: true }, "me")).toEqual({
      categoryId: "__payments",
      kind: "payment",
      from: "bo",
      to: "me",
    });
  });
});
