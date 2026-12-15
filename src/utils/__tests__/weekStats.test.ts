import { describe, expect, it } from "vite-plus/test";
import type { LedgerCategory, LedgerEntry, LedgerMonth, LedgerRollup } from "@/types/ledger";
import type { BudgetRow } from "@/utils/ledgerStats";
import {
  aggregateWeek,
  tightestBudget,
  weekendShare,
  weekSeries,
  weekTotalFromMonths,
} from "@/utils/weekStats";

// Mon 30 Nov 2026 – Sun 6 Dec 2026: a week across a month end.
const DAYS = [
  "2026-11-30",
  "2026-12-01",
  "2026-12-02",
  "2026-12-03",
  "2026-12-04",
  "2026-12-05",
  "2026-12-06",
];

const entry = (date: string, amount: number, categoryId = "food", authorUid = "u1") =>
  ({ id: date + amount, date, amount, currency: "JPY", categoryId, authorUid }) as LedgerEntry;

describe("aggregateWeek", () => {
  it("counts the week's entries only, across the month end", () => {
    const agg = aggregateWeek(
      DAYS,
      [entry("2026-11-29", 999), entry("2026-11-30", 1000), entry("2026-12-06", 500, "fun")],
      [],
    );
    expect(agg.totals).toEqual({ JPY: 1500 });
    expect(agg.byCategory).toEqual({ food: { JPY: 1000 }, fun: { JPY: 500 } });
    expect(agg.byDay).toEqual({ "30": { JPY: 1000 }, "06": { JPY: 500 } });
    expect(agg.entryCount).toBe(2);
  });

  it("adds a sublog's spending on the week's days to its linked category", () => {
    const rollup = {
      month: "2026-12",
      categoryId: "trip",
      byDay: { "01": { JPY: 300 }, "10": { JPY: 9999 } },
      countByDay: { "01": 2, "10": 5 },
    } as unknown as LedgerRollup;
    const agg = aggregateWeek(DAYS, [], [rollup]);
    expect(agg.totals).toEqual({ JPY: 300 });
    expect(agg.byCategory).toEqual({ trip: { JPY: 300 } });
    expect(agg.rolledUp).toEqual({ trip: 2 });
  });

  it("keeps a sublog's one-offs on the week's days as one-offs on its line", () => {
    const rollup = {
      month: "2026-12",
      categoryId: "trip",
      byDay: { "01": { JPY: 5300 }, "10": { JPY: 9999 } },
      oneOffByDay: { "01": { JPY: 5000 }, "10": { JPY: 9000 } },
      countByDay: { "01": 2, "10": 5 },
    } as unknown as LedgerRollup;
    const agg = aggregateWeek(DAYS, [], [rollup]);
    expect(agg.byCategory).toEqual({ trip: { JPY: 5300 } });
    expect(agg.oneOffByCategory).toEqual({ trip: { JPY: 5000 } });
  });
});

describe("weekSeries", () => {
  it("runs to today for the week under way, else all seven days", () => {
    const byDay = { "30": { JPY: 100 }, "01": { JPY: 50 } };
    const now = weekSeries(DAYS, byDay, "JPY", "2026-12-02");
    expect(now.map((p) => p.amount)).toEqual([100, 50, 0]);
    expect(now[2].cumulative).toBe(150);
    expect(weekSeries(DAYS, byDay, "JPY", "2027-01-01")).toHaveLength(7);
  });
});

describe("weekTotalFromMonths", () => {
  it("adds the days' totals from each month's summary", () => {
    const byMonth = {
      "2026-11": { byDay: { "30": { JPY: 100 } } },
      "2026-12": { byDay: { "01": { JPY: 20 }, "07": { JPY: 999 } } },
    } as unknown as Record<string, LedgerMonth>;
    expect(weekTotalFromMonths(DAYS, byMonth, "JPY")).toBe(120);
  });
});

describe("weekendShare", () => {
  const byDay = { "30": { JPY: 600 }, "05": { JPY: 300 }, "06": { JPY: 100 } };
  it("is the share spent on Saturdays and Sundays so far", () => {
    expect(weekendShare(DAYS, byDay, "JPY", "2026-12-06")).toBeCloseTo(0.4);
    expect(weekendShare(DAYS, byDay, "JPY", "2026-12-05")).toBeCloseTo(300 / 900);
  });

  it("waits for a weekend day to go by, and for some spending", () => {
    expect(weekendShare(DAYS, byDay, "JPY", "2026-12-04")).toBeNull();
    expect(weekendShare(DAYS, {}, "JPY", "2026-12-06")).toBeNull();
  });
});

describe("tightestBudget", () => {
  const row = (id: string, amount: number, budget?: number): BudgetRow => ({
    id,
    name: id,
    amount,
    share: 0,
    budget,
    over: budget !== undefined && amount > budget,
  });
  const categories = [
    { id: "rent", name: "rent", order: 0, fixed: true },
    { id: "food", name: "food", order: 1 },
    { id: "fun", name: "fun", order: 2 },
  ] as unknown as LedgerCategory[];

  it("picks the everyday budget nearest (or furthest past) its limit", () => {
    const rows = [row("rent", 100000, 100000), row("food", 9000, 10000), row("fun", 500, 5000)];
    expect(tightestBudget(rows, categories)?.id).toBe("food");
    expect(tightestBudget([...rows, row("fun", 6000, 5000)].slice(1), categories)?.id).toBe("fun");
  });

  it("is null without an everyday budget that has spending", () => {
    expect(tightestBudget([row("rent", 100000, 100000), row("fun", 0, 5000)], categories)).toBe(
      null,
    );
  });
});
