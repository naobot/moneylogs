import { describe, it, expect } from "vite-plus/test";
import {
  editPlan,
  pieSlices,
  planBudget,
  planGroupOf,
  resetToDefaultsOps,
  roundingStep,
  SAVING_STYLES,
  SavingStyleId,
} from "@/features/ledger/budgetWizard/budgetPlan";
import { DEFAULT_CATEGORIES } from "@/utils/ledger";
import { applyCategoryOps } from "@/utils/ledgerCategories";
import { LedgerCategory } from "@/types/ledger";

const plan = (overrides: Partial<Parameters<typeof planBudget>[0]> = {}) => {
  const result = planBudget({
    income: 400_000,
    housing: 100_000,
    utilities: 15_000,
    style: "steady",
    seed: 1,
    ...overrides,
  });
  if (!result.ok) throw new Error("expected a plan");
  return result;
};
const amountOf = (p: ReturnType<typeof plan>, id: string) =>
  p.rows.find((r) => r.id === id)!.amount;

describe("planBudget", () => {
  it("covers every default category in order and adds up to the income", () => {
    const p = plan();
    expect(p.rows.map((r) => r.id)).toEqual(DEFAULT_CATEGORIES.map((c) => c.id));
    const total = p.rows.reduce((s, r) => s + r.amount, 0) + p.savings.amount;
    expect(total).toBeCloseTo(400_000, 2);
    const pcts = p.rows.reduce((s, r) => s + r.pct, 0) + p.savings.pct;
    expect(Math.abs(pcts - 100)).toBeLessThanOrEqual(0.5); // each % rounds on its own
    expect(p.savings.pct).toBeCloseTo((p.savings.amount / 400_000) * 100, 1);
  });

  it("keeps housing and utilities exactly as entered", () => {
    const p = plan();
    expect(amountOf(p, "housing")).toBe(100_000);
    expect(amountOf(p, "utilities")).toBe(15_000);
  });

  it.each(SAVING_STYLES.map((s) => [s.id, s.savings] as const))(
    "saves within the %s range (plus rounding leftovers)",
    (style, [min, max]) => {
      for (let seed = 1; seed <= 20; seed++) {
        const p = plan({ style: style as SavingStyleId, seed });
        const rate = p.savings.amount / 400_000;
        expect(rate).toBeGreaterThanOrEqual(min - 1e-9);
        // Rounding to whole steps leaves less than one step over for savings.
        expect(rate).toBeLessThan(max + roundingStep(400_000) / 400_000);
      }
    },
  );

  it("gives discretionary categories less when saving hard", () => {
    const discretionary = (style: SavingStyleId) => {
      let sum = 0;
      for (let seed = 1; seed <= 20; seed++) {
        const p = plan({ style, seed });
        sum += ["food", "shopping", "entertainment", "travel"].reduce(
          (s, id) => s + amountOf(p, id),
          0,
        );
      }
      return sum;
    };
    expect(discretionary("frugal")).toBeLessThan(discretionary("relaxed"));
  });

  it("rounds suggestions to a step that suits the income", () => {
    expect(roundingStep(400_000)).toBe(1000);
    expect(roundingStep(4_000)).toBe(10);
    expect(roundingStep(50)).toBe(1);
    const p = plan({ income: 4_000, housing: 1_500, utilities: 150 });
    for (const id of ["groceries", "food", "travel", "other"]) {
      expect(amountOf(p, id) % 10).toBe(0);
    }
  });

  it("is repeatable for a seed and changes on a re-roll", () => {
    expect(plan({ seed: 7 })).toEqual(plan({ seed: 7 }));
    expect(plan({ seed: 7 }).rows).not.toEqual(plan({ seed: 8 }).rows);
  });

  it("refuses when housing and utilities take the whole income", () => {
    expect(
      planBudget({ income: 1000, housing: 900, utilities: 100, style: "steady", seed: 1 }),
    ).toEqual({ ok: false, error: "fixed-costs-too-high" });
  });

  it("lowers savings to leave room for everyday spending, and says so", () => {
    const p = plan({ income: 1000, housing: 700, utilities: 100, style: "frugal" });
    expect(p.savingsCapped).toBe(true);
    // 200 left after fixed costs; at least 150 (15%) stays for everyday categories.
    const everyday = p.rows
      .filter((r) => r.id !== "housing" && r.id !== "utilities")
      .reduce((s, r) => s + r.amount, 0);
    expect(everyday).toBe(150);
    expect(plan().savingsCapped).toBe(false);
  });
});

describe("resetToDefaultsOps", () => {
  const defaults = (): LedgerCategory[] => DEFAULT_CATEGORIES.map((c) => ({ ...c }));
  const resetResult = (categories: LedgerCategory[]) => {
    const reset = resetToDefaultsOps(categories);
    const after = applyCategoryOps(categories, reset.ops);
    const active = after.filter((c) => !c.archived).sort((a, b) => a.order - b.order);
    return { reset, after, active };
  };
  const defaultNames = DEFAULT_CATEGORIES.map((c) => c.name);

  it("does nothing when the categories are already the defaults", () => {
    const { reset } = resetResult(defaults());
    expect(reset.ops).toEqual([]);
    expect(reset.summary).toEqual({ added: [], restored: [], renamed: [], archived: [] });
  });

  it("adds deleted, restores archived, archives custom and renamed, and reorders", () => {
    const categories: LedgerCategory[] = [
      { id: "coffee", name: "Coffee", order: 0 },
      ...defaults()
        .filter((c) => c.id !== "travel")
        .map((c, i) => ({
          ...c,
          order: 10 - i,
          ...(c.id === "food" && { name: "Eating out" }),
          ...(c.id === "health" && { archived: true }),
        })),
    ];
    const { reset, after, active } = resetResult(categories);
    expect(active.map((c) => c.name)).toEqual(defaultNames);
    expect(after.find((c) => c.id === "coffee")?.archived).toBe(true); // archived, not deleted
    // A renamed default keeps its name and entries, archived: a fresh Food plays its part.
    expect(after.find((c) => c.id === "food")).toMatchObject({
      name: "Eating out",
      archived: true,
    });
    expect(reset.idFor.food).toBe("food-2");
    expect(reset.summary).toEqual({
      added: ["Food", "Travel"],
      restored: ["Health"],
      renamed: [],
      archived: ["Coffee", "Eating out"],
    });
  });

  it('never repurposes a renamed default: "Food" now "Subscriptions" stays what it is', () => {
    const categories = defaults().map((c) =>
      c.id === "food" ? { ...c, name: "Subscriptions", fixed: true } : c,
    );
    const { reset, after, active } = resetResult(categories);
    expect(active.map((c) => c.name)).toEqual(defaultNames);
    expect(after.find((c) => c.id === "food")).toMatchObject({
      name: "Subscriptions",
      archived: true,
    });
    expect(reset.summary.renamed).toEqual([]);
    // The fresh Food is everyday spending, whatever Subscriptions was.
    expect(reset.fixed.food).toBe(false);
  });

  it("tidies a default's case and spacing without counting it as renamed away", () => {
    const categories = defaults().map((c) => (c.id === "food" ? { ...c, name: " food " } : c));
    const { reset, after } = resetResult(categories);
    expect(reset.idFor.food).toBe("food");
    expect(after.find((c) => c.id === "food")).toMatchObject({ name: "Food" });
    expect(reset.summary.archived).toEqual([]);
  });

  it("adds housing back as a fixed cost, under a free id when its own is taken", () => {
    const categories = defaults().map((c) =>
      c.id === "housing" ? { ...c, name: "Storage unit" } : c,
    );
    const { reset, after } = resetResult(categories);
    const housing = after.find((c) => c.id === reset.idFor.housing)!;
    expect(housing).toMatchObject({ id: "housing-2", name: "Housing" });
    expect(housing.archived).toBeFalsy();
    expect(reset.fixed.housing).toBe(true);
  });

  it("says which parts are fixed costs in this log, as it has them marked", () => {
    const categories = defaults().map((c) =>
      c.id === "food" ? { ...c, fixed: true } : c.id === "utilities" ? { ...c, fixed: false } : c,
    );
    const { fixed } = resetToDefaultsOps(categories);
    expect(fixed).toMatchObject({ housing: true, utilities: false, food: true, groceries: false });
    expect(planGroupOf("food", fixed.food)).toBe("fixed");
    expect(planGroupOf("utilities", fixed.utilities)).toBe("essentials");
    // Without the log's say, the defaults.
    expect(planGroupOf("housing")).toBe("fixed");
    expect(planGroupOf("food")).toBe("lifestyle");
  });

  it("reuses a re-created default matched by name, keeping its id", () => {
    const categories = defaults().map((c) =>
      c.id === "food" ? { ...c, id: "food-2", name: "food" } : c,
    );
    const { reset, active } = resetResult(categories);
    expect(reset.idFor.food).toBe("food-2");
    expect(reset.summary.added).toEqual([]);
    expect(active.map((c) => c.name)).toEqual(defaultNames);
  });

  it("gives defaults their emoji, without replacing one the log chose", () => {
    const categories = defaults()
      .filter((c) => c.id !== "travel")
      .map((c) => {
        if (c.id === "food") return { ...c, emoji: "🍙" };
        const { emoji: _none, ...rest } = c;
        return rest;
      });
    const { after } = resetResult(categories);
    const emojiOf = (id: string) => after.find((c) => c.id === id)?.emoji;
    expect(emojiOf("travel")).toBe("✈️"); // added back
    expect(emojiOf("groceries")).toBe("🛒"); // kept, had none
    expect(emojiOf("food")).toBe("🍙"); // kept its own
  });

  it("flags when restoring the defaults would pass the category cap", () => {
    const many: LedgerCategory[] = Array.from({ length: 48 }, (_, i) => ({
      id: `c${i}`,
      name: `C${i}`,
      order: i,
      archived: i > 0,
    }));
    expect(resetToDefaultsOps(many).tooMany).toBe(true);
    expect(resetToDefaultsOps(defaults()).tooMany).toBe(false);
  });
});

describe("editPlan", () => {
  const rows = [
    { id: "housing", amount: 500, pct: 50 },
    { id: "food", amount: 300, pct: 30 },
  ];

  it("leaves the suggestion alone without edits", () => {
    const e = editPlan(rows, {}, 1000);
    expect(e.rows.map((r) => [r.raw, r.amount, r.pct])).toEqual([
      ["500", 500, 50],
      ["300", 300, 30],
    ]);
    expect(e.savings).toEqual({ amount: 200, pct: 20 });
    expect(e.over).toBe(0);
    expect(e.hasInvalid).toBe(false);
  });

  it("recomputes amounts, %s and savings from edits; empty counts as zero", () => {
    const e = editPlan(rows, { food: "", housing: "1,000" }, 2000);
    expect(e.rows.map((r) => [r.amount, r.pct])).toEqual([
      [1000, 50],
      [0, 0],
    ]);
    expect(e.savings).toEqual({ amount: 1000, pct: 50 });
  });

  it("reports how far the total goes past the income", () => {
    const e = editPlan(rows, { housing: "900" }, 1000);
    expect(e.over).toBe(200);
    expect(e.savings).toEqual({ amount: 0, pct: 0 });
  });

  it("flags amounts that aren't numbers, counting them as zero meanwhile", () => {
    const e = editPlan(rows, { food: "lots" }, 1000);
    expect(e.hasInvalid).toBe(true);
    expect(e.rows[1]).toMatchObject({ raw: "lots", invalid: true, amount: 0 });
  });
});

describe("pie", () => {
  it("groups categories: fixed costs, essentials, lifestyle, savings", () => {
    expect(planGroupOf("housing")).toBe("fixed");
    expect(planGroupOf("utilities")).toBe("fixed");
    expect(planGroupOf("groceries")).toBe("essentials");
    expect(planGroupOf("other")).toBe("essentials");
    expect(planGroupOf("food")).toBe("lifestyle");
    expect(planGroupOf("travel")).toBe("lifestyle");
    expect(planGroupOf("savings")).toBe("savings");
  });

  it("orders slices by group, sizes them by value, and drops zeros", () => {
    const datum = (id: string, value: number) => ({
      id,
      name: id,
      group: planGroupOf(id),
      value,
      label: "",
    });
    const slices = pieSlices([
      datum("savings", 25),
      datum("food", 25),
      datum("travel", 0),
      datum("groceries", 25),
      datum("housing", 25),
    ]);
    expect(slices.map((s) => s.id)).toEqual(["housing", "groceries", "food", "savings"]);
    expect(slices[0].start).toBe(0);
    expect(slices[1].start).toBeCloseTo(Math.PI / 2);
    expect(slices[3].end).toBeCloseTo(2 * Math.PI);
  });
});
