import { describe, expect, it } from "vite-plus/test";
import { LedgerCategory, LedgerMonth, LedgerRollup } from "@/types/ledger";
import {
  chartHiddenIds,
  fixedIdsOf,
  rollupsWithoutFixed,
  totalsWithoutFixed,
  withoutFixed,
} from "@/utils/fixedCosts";
import { ONE_OFF_LINE, SUBLOG_FIXED_LINE } from "../../../functions/src/ledgerAggregate";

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
    // One-offs go with fixed costs.
    expect([...chartHiddenIds(fixed, false, true)]).toEqual([
      "rent",
      ONE_OFF_LINE,
      SUBLOG_FIXED_LINE,
    ]);
    expect([...chartHiddenIds(fixed, true, false)]).toEqual(["__payments"]);
    expect([...chartHiddenIds(fixed, false, false)]).toEqual([
      "rent",
      ONE_OFF_LINE,
      SUBLOG_FIXED_LINE,
      "__payments",
    ]);
  });
});

describe("one-offs in stats graphs", () => {
  const hidden = chartHiddenIds(new Set(["housing"]), false, true);
  const entry = (categoryId: string, extra = {}) => ({ categoryId, amount: 1, ...extra });

  it("leave the graphs with fixed costs, and come back with them", () => {
    const list = [entry("food"), entry("food", { oneOff: true }), entry("housing")];
    expect(withoutFixed(list, hidden)).toEqual([entry("food")]);
    expect(withoutFixed(list, chartHiddenIds(new Set(["housing"]), true, true))).toEqual(list);
  });

  it("come off a past month's totals once, even in a hidden category", () => {
    const month = {
      totals: { JPY: 251200 },
      byCategory: { housing: { JPY: 100000 }, food: { JPY: 151200 } },
      oneOffByCategory: { housing: { JPY: 20000 }, food: { JPY: 150000 } },
    } as unknown as LedgerMonth;
    expect(totalsWithoutFixed(month, hidden)).toEqual({ JPY: 1200 });
  });

  it("come out of a sublog's roll-up, day and line", () => {
    const rollup = {
      categoryId: "sublog-x",
      totals: { JPY: 151200 },
      byCategory: { "sublog-x": { JPY: 151200 } },
      byDay: { "02": { JPY: 151200 } },
      oneOffByCategory: { "sublog-x": { JPY: 150000 } },
      oneOffByDay: { "02": { JPY: 150000 } },
      byMember: { u1: { JPY: 151200 } },
      oneOffByMember: { u1: { JPY: 150000 } },
    } as unknown as LedgerRollup;
    const [out] = rollupsWithoutFixed([rollup], hidden);
    expect(out).toMatchObject({
      totals: { JPY: 1200 },
      byCategory: { "sublog-x": { JPY: 1200 } },
      byDay: { "02": { JPY: 1200 } },
      byMember: { u1: { JPY: 1200 } },
    });
    expect(rollupsWithoutFixed([rollup], new Set())[0]).toBe(rollup);
  });
});

describe("sublogs' fixed costs in stats graphs", () => {
  const hidden = chartHiddenIds(new Set(), false, true);
  const rollup = {
    categoryId: "sublog-home",
    totals: { JPY: 101200 },
    byCategory: { "sublog-home": { JPY: 101200 } },
    byDay: { "01": { JPY: 100500 }, "02": { JPY: 700 } },
    byMember: { u1: { JPY: 101200 } },
    sublogFixedByCategory: { "sublog-home": { JPY: 100000 } },
    fixedByDay: { "01": { JPY: 100000 } },
    fixedByMember: { u1: { JPY: 100000 } },
  } as unknown as LedgerRollup;

  it("come out of a roll-up while fixed costs are hidden", () => {
    expect(rollupsWithoutFixed([rollup], hidden)[0]).toMatchObject({
      totals: { JPY: 1200 },
      byCategory: { "sublog-home": { JPY: 1200 } },
      byDay: { "01": { JPY: 500 }, "02": { JPY: 700 } },
      byMember: { u1: { JPY: 1200 } },
    });
    expect(rollupsWithoutFixed([rollup], chartHiddenIds(new Set(), true, true))[0]).toBe(rollup);
  });

  it("come off a past month's totals", () => {
    const month = {
      totals: { JPY: 101200 },
      byCategory: { "sublog-home": { JPY: 101200 } },
      sublogFixedByCategory: { "sublog-home": { JPY: 100000 } },
    } as unknown as LedgerMonth;
    expect(totalsWithoutFixed(month, hidden)).toEqual({ JPY: 1200 });
  });
});
