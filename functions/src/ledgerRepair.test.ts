import { describe, it, expect } from "vite-plus/test";
import { aggregateMonth, INCOME_CATEGORY } from "./ledgerAggregate";
import { freshMonth, summaryDrift } from "./ledgerRepair";
import { rollupFor } from "./ledgerRollup";

const entry = (amount: number, categoryId: string, extra: Record<string, unknown> = {}) => ({
  amount,
  currency: "JPY",
  categoryId,
  authorUid: "u1",
  date: "2026-11-03",
  ...extra,
});

const ENTRIES = [
  entry(5000, "food"),
  entry(1200, "food", { kind: "credit" }),
  entry(300000, INCOME_CATEGORY, { kind: "credit" }),
];

/** What a build from before money in stored: every entry counted as spending. */
const beforeCredits = (entries: ReadonlyArray<Record<string, unknown>>) =>
  aggregateMonth(entries.map(({ kind: _kind, ...e }) => e as ReturnType<typeof entry>));

describe("summaryDrift", () => {
  it("finds nothing wrong with a summary this build wrote", () => {
    const fresh = freshMonth(ENTRIES, []);
    expect(summaryDrift({ ...fresh, computedAt: "later" } as never, fresh)).toEqual([]);
  });

  it("flags a summary that counted refunds and income as spending", () => {
    const fresh = freshMonth(ENTRIES, []);
    expect(fresh.totals).toEqual({ JPY: 3800 });
    expect(summaryDrift(beforeCredits(ENTRIES), fresh)).toEqual([
      "totals",
      "income",
      "byCategory",
      "byMember",
      "byDay",
    ]);
  });

  it("treats a missing summary as drift only when there are entries or roll-ups", () => {
    expect(summaryDrift(undefined, freshMonth(ENTRIES, []))).toEqual(["missing"]);
    expect(summaryDrift(undefined, freshMonth([], []))).toEqual([]);
    const rollup = {
      month: "2026-11",
      categoryId: "sublog-l1",
      ...rollupFor(ENTRIES, ["u1"], "sublog-l1"),
    };
    expect(summaryDrift(undefined, freshMonth([], [rollup]))).toEqual(["missing"]);
  });

  it("ignores rounding noise and zero lines", () => {
    const fresh = freshMonth([entry(10.1, "food"), entry(0.2, "food")], []);
    const stored = { ...fresh, totals: { JPY: 10.300000000000001, CAD: 0 } };
    expect(summaryDrift(stored, fresh)).toEqual([]);
  });

  it("checks a parent month with its roll-ups merged in", () => {
    const rollup = {
      month: "2026-11",
      linkId: "l1",
      categoryId: "sublog-l1",
      ...rollupFor(ENTRIES, ["u1"], "sublog-l1"),
    };
    const fresh = freshMonth([entry(1000, "rent")], [rollup]);
    // The sublog's refund nets off; its income stays in the sublog.
    expect(fresh.byCategory["sublog-l1"]).toEqual({ JPY: 3800 });
    expect(fresh.income).toBeUndefined();
    const stale = freshMonth(
      [entry(1000, "rent")],
      [{ ...rollup, ...beforeCredits(ENTRIES.map((e) => ({ ...e, categoryId: "sublog-l1" }))) }],
    );
    expect(summaryDrift(stale, fresh)).toContain("totals");
  });
});
