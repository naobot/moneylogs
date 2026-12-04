import { describe, expect, it } from "vite-plus/test";
import type { LedgerCategory, LedgerEntry } from "@/types/ledger";
import { INCOME_CATEGORY } from "@/utils/ledger";
import { searchEntries } from "../entrySearch";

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
});
