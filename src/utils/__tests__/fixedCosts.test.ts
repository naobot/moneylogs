import { describe, expect, it } from "vite-plus/test";
import { LedgerCategory, LedgerMonth } from "@/types/ledger";
import { chartHiddenIds, fixedIdsOf, totalsWithoutFixed, withoutFixed } from "@/utils/fixedCosts";

const categories = [
  { id: "housing", name: "housing", order: 0 }, // fixed by default
  { id: "utilities", name: "utilities", order: 1, fixed: false }, // marked not fixed
  { id: "gym", name: "gym", order: 2, fixed: true },
  { id: "groceries", name: "groceries", order: 3 },
] as LedgerCategory[];

describe("fixed costs in stats graphs", () => {
  it("finds the fixed categories, defaults and marks both", () => {
    expect([...fixedIdsOf(categories)].sort()).toEqual(["gym", "housing"]);
  });

  it("drops entries in fixed categories, and keeps the list as is with none", () => {
    const entries = [{ categoryId: "housing" }, { categoryId: "groceries" }, { categoryId: "gym" }];
    expect(withoutFixed(entries, fixedIdsOf(categories))).toEqual([{ categoryId: "groceries" }]);
    expect(withoutFixed(entries, new Set())).toBe(entries);
  });

  it("takes fixed categories off a month summary's totals, per currency", () => {
    const month = {
      totals: { JPY: 120000, CAD: 50.1 },
      byCategory: {
        housing: { JPY: 95000 },
        gym: { CAD: 30.05 },
        groceries: { JPY: 25000, CAD: 20.05 },
      },
    } as Pick<LedgerMonth, "totals" | "byCategory">;
    expect(totalsWithoutFixed(month, fixedIdsOf(categories))).toEqual({ JPY: 25000, CAD: 20.05 });
    expect(totalsWithoutFixed(month, new Set())).toBe(month.totals);
    expect(totalsWithoutFixed(undefined, fixedIdsOf(categories))).toBeUndefined();
  });
});

describe("chartHiddenIds", () => {
  const fixed = new Set(["rent"]);
  it("hides fixed costs and loans & paybacks, each on its own switch", () => {
    expect([...chartHiddenIds(fixed, true, true)]).toEqual([]);
    expect([...chartHiddenIds(fixed, false, true)]).toEqual(["rent"]);
    expect([...chartHiddenIds(fixed, true, false)]).toEqual(["__payments"]);
    expect([...chartHiddenIds(fixed, false, false)]).toEqual(["rent", "__payments"]);
  });
});
