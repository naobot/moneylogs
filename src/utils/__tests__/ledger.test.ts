import { describe, it, expect } from "vite-plus/test";
import {
  DEFAULT_CATEGORIES,
  activeCategories,
  entryCategories,
  formatMonth,
  INCOME_CATEGORY,
  isValidDateKey,
  isValidMonthKey,
  ledgerViewPath,
  monthKeyOf,
  normaliseCategoryName,
  resolveCategory,
  shiftMonth,
  todayInTz,
  trailingMonths,
  validateEntry,
} from "@/utils/ledger";
import { categoryEmoji } from "@/utils/ledgerCategories";
import { isCurrency } from "@/utils/currency";
import { LedgerCategory } from "@/types/ledger";

const CATS: LedgerCategory[] = [
  { id: "b", name: "Bravo", order: 2 },
  { id: "a", name: "Alpha", order: 1 },
  { id: "z", name: "Zulu", order: 0, archived: true },
];

describe("date and month keys", () => {
  it("validates real calendar dates only", () => {
    expect(isValidDateKey("2026-11-08")).toBe(true);
    expect(isValidDateKey("2024-02-29")).toBe(true);
    expect(isValidDateKey("2026-02-29")).toBe(false);
    expect(isValidDateKey("2026-13-01")).toBe(false);
    expect(isValidDateKey("2026-1-01")).toBe(false);
    expect(isValidDateKey("")).toBe(false);
  });

  it("validates month keys", () => {
    expect(isValidMonthKey("2026-11")).toBe(true);
    expect(isValidMonthKey("2026-00")).toBe(false);
    expect(isValidMonthKey("2026-11-01")).toBe(false);
  });

  it("derives the month from a date", () => {
    expect(monthKeyOf("2026-11-08")).toBe("2026-11");
  });

  it("shifts months across year boundaries", () => {
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-05", 0)).toBe("2026-05");
  });

  it("lists trailing months oldest first", () => {
    expect(trailingMonths("2026-02", 3)).toEqual(["2025-12", "2026-01", "2026-02"]);
  });

  it("formats a month label", () => {
    expect(formatMonth("2026-11")).toBe("Nov 2026");
  });

  it("computes today in a given timezone", () => {
    // 2026-11-08T23:30Z is already the 9th in Tokyo but still the 8th in Vancouver
    const now = Date.UTC(2026, 10, 8, 23, 30);
    expect(todayInTz("Asia/Tokyo", now)).toBe("2026-11-09");
    expect(todayInTz("America/Vancouver", now)).toBe("2026-11-08");
  });

  it("falls back to the browser timezone for an invalid zone", () => {
    expect(isValidDateKey(todayInTz("Not/AZone"))).toBe(true);
  });
});

describe("categories", () => {
  it("ships unique default category ids in order", () => {
    const ids = DEFAULT_CATEGORIES.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(DEFAULT_CATEGORIES.map((c) => c.order)).toEqual(ids.map((_, i) => i));
  });

  it("gives every default a distinct emoji that a setEmoji would keep", () => {
    const emoji = DEFAULT_CATEGORIES.map((c) => c.emoji);
    expect(emoji.every((e) => !!e && categoryEmoji(e) === e)).toBe(true);
    expect(new Set(emoji).size).toBe(emoji.length);
  });

  it("normalises whitespace in names", () => {
    expect(normaliseCategoryName("  Eating   out ")).toBe("Eating out");
  });

  it("returns active categories sorted by order", () => {
    expect(activeCategories(CATS).map((c) => c.id)).toEqual(["a", "b"]);
  });

  it("leaves linked lines out of entry categories, but not ended ones", () => {
    const cats = [
      ...CATS,
      { id: "sublog-l1", name: "Trip", order: 3, sublog: { linkId: "l1" } },
      { id: "sublog-l0", name: "Old", order: 4, sublog: { linkId: "l0", unlinkedAt: {} as never } },
    ];
    expect(activeCategories(cats).map((c) => c.id)).toEqual(["a", "b", "sublog-l1", "sublog-l0"]);
    expect(entryCategories(cats).map((c) => c.id)).toEqual(["a", "b", "sublog-l0"]);
  });

  it("resolves archived and unknown categories", () => {
    expect(resolveCategory("z", CATS).name).toBe("Zulu");
    expect(resolveCategory("gone", CATS)).toMatchObject({ id: "gone", name: "Uncategorised" });
  });
});

describe("validateEntry", () => {
  const valid = { amount: 1200, currency: "JPY" as const, categoryId: "a", date: "2026-11-08" };

  it("accepts a valid entry", () => {
    expect(validateEntry(valid, CATS)).toEqual([]);
  });

  it("takes income only as money in, and refunds against a category", () => {
    const income = { ...valid, categoryId: INCOME_CATEGORY };
    expect(validateEntry({ ...income, kind: "credit" }, CATS)).toEqual([]);
    expect(validateEntry(income, CATS)).toEqual(["category"]);
    expect(validateEntry({ ...valid, kind: "credit" }, CATS)).toEqual([]);
    expect(validateEntry({ ...valid, kind: "debit" as never }, CATS)).toEqual(["category"]);
  });

  it("names income wherever a category is shown", () => {
    expect(resolveCategory(INCOME_CATEGORY, CATS).name).toBe("Income");
  });

  it("allows archived categories so old entries stay editable", () => {
    expect(validateEntry({ ...valid, categoryId: "z" }, CATS)).toEqual([]);
  });

  it("rejects linked lines, which only roll-ups fill, but not ended ones", () => {
    const cats = [
      ...CATS,
      { id: "sublog-l1", name: "Trip", order: 3, sublog: { linkId: "l1" } },
      { id: "sublog-l0", name: "Old", order: 4, sublog: { linkId: "l0", unlinkedAt: {} as never } },
    ];
    expect(validateEntry({ ...valid, categoryId: "sublog-l1" }, cats)).toEqual(["category"]);
    expect(validateEntry({ ...valid, categoryId: "sublog-l0" }, cats)).toEqual([]);
  });

  it("rejects non-positive or non-finite amounts", () => {
    expect(validateEntry({ ...valid, amount: 0 }, CATS)).toEqual(["amount"]);
    expect(validateEntry({ ...valid, amount: -5 }, CATS)).toEqual(["amount"]);
    expect(validateEntry({ ...valid, amount: NaN }, CATS)).toEqual(["amount"]);
  });

  it("flags every invalid field", () => {
    expect(
      validateEntry(
        {
          amount: 1,
          currency: "XYZ" as never,
          categoryId: "nope",
          date: "2026-02-30",
          note: "x".repeat(141),
        },
        CATS,
      ),
    ).toEqual(["currency", "category", "date", "note"]);
  });
});

describe("isCurrency", () => {
  it("recognises supported currency codes", () => {
    expect(isCurrency("SGD")).toBe(true);
    expect(isCurrency("XYZ")).toBe(false);
    expect(isCurrency(undefined)).toBe(false);
  });
});

describe("ledgerViewPath", () => {
  it("links the entries and stats views, carrying a non-current month", () => {
    expect(ledgerViewPath("abc", "stats", "2026-11", "2026-11")).toBe("/l/abc/stats");
    expect(ledgerViewPath("abc", "stats", "2026-09", "2026-11")).toBe("/l/abc/stats?month=2026-09");
    expect(ledgerViewPath("abc", "entries", "2026-09", "2026-11")).toBe("/l/abc?month=2026-09");
    expect(ledgerViewPath("abc", "entries", "2026-11", "2026-11")).toBe("/l/abc");
  });

  it("links search without a month: it covers them all", () => {
    expect(ledgerViewPath("abc", "search", "2026-09", "2026-11")).toBe("/l/abc/search");
  });
});
