import { describe, it, expect } from "vite-plus/test";
import {
  applyCategoryOp,
  applyCategoryOps,
  budgetDraftKey,
  budgetDraftOps,
  newBudgetCurrency,
  budgetFieldError,
  budgetFieldValue,
  categoryEmoji,
  categoryNameError,
  guessFixed,
  hasAnyBudget,
  isFixedCategory,
  preferredBudgetCurrency,
  MAX_CATEGORIES,
  newCategoryId,
  normaliseOrder,
  type CategoryOp,
} from "@/utils/ledgerCategories";
import { budgetsChanged } from "@/utils/budgetHistory";
import { LedgerCategory } from "@/types/ledger";

const cats = (): LedgerCategory[] => [
  { id: "food", name: "Food", order: 0 },
  { id: "transport", name: "Transport", order: 1 },
  { id: "rent", name: "Rent", order: 2 },
  { id: "old", name: "Old", order: 3, archived: true },
];
const names = (list: LedgerCategory[]) => list.map((c) => `${c.name}${c.archived ? "*" : ""}`);

describe("categoryNameError", () => {
  it("rejects empty, too long and duplicate names (case/space-insensitive)", () => {
    expect(categoryNameError("   ", cats())).toMatch(/empty/);
    expect(categoryNameError("x".repeat(21), cats())).toMatch(/20 characters/);
    expect(categoryNameError("  food ", cats())).toMatch(/already exists/);
    expect(categoryNameError("OLD", cats())).toMatch(/archived.*restore/);
    expect(categoryNameError("Coffee", cats())).toBeUndefined();
  });

  it("lets a category keep its own name when renaming", () => {
    expect(categoryNameError("FOOD", cats(), "food")).toBeUndefined();
  });
});

describe("newCategoryId", () => {
  it("slugifies and de-duplicates", () => {
    expect(newCategoryId("Eating Out!", cats())).toBe("eating-out");
    expect(newCategoryId("Food", cats())).toBe("food-2");
    expect(newCategoryId("Food", [...cats(), { id: "food-2", name: "x", order: 9 }])).toBe(
      "food-3",
    );
    expect(newCategoryId("☕", cats())).toBe("category");
  });
});

describe("normaliseOrder", () => {
  it("puts active categories first and renumbers", () => {
    const list = normaliseOrder([
      { id: "a", name: "A", order: 5, archived: true },
      { id: "b", name: "B", order: 9 },
      { id: "c", name: "C", order: 1 },
    ]);
    expect(list.map((c) => [c.id, c.order])).toEqual([
      ["c", 0],
      ["b", 1],
      ["a", 2],
    ]);
  });
});

describe("applyCategoryOp", () => {
  it("adds after the active categories, before archived ones", () => {
    const list = applyCategoryOp(cats(), { type: "add", id: "coffee", name: " Coffee " });
    expect(names(list)).toEqual(["Food", "Transport", "Rent", "Coffee", "Old*"]);
  });

  it("skips adds that clash or exceed the cap", () => {
    expect(applyCategoryOp(cats(), { type: "add", id: "x", name: "food" })).toHaveLength(4);
    const full = Array.from({ length: MAX_CATEGORIES }, (_, i) => ({
      id: `c${i}`,
      name: `C${i}`,
      order: i,
    }));
    expect(applyCategoryOp(full, { type: "add", id: "x", name: "New" })).toHaveLength(
      MAX_CATEGORIES,
    );
  });

  it("renames, keeping the id", () => {
    const list = applyCategoryOp(cats(), { type: "rename", id: "food", name: "Eating out" });
    expect(list[0]).toMatchObject({ id: "food", name: "Eating out" });
  });

  it("moves within the active list and clamps the index", () => {
    expect(names(applyCategoryOp(cats(), { type: "move", id: "rent", toIndex: 0 }))).toEqual([
      "Rent",
      "Food",
      "Transport",
      "Old*",
    ]);
    expect(names(applyCategoryOp(cats(), { type: "move", id: "food", toIndex: 99 }))).toEqual([
      "Transport",
      "Rent",
      "Food",
      "Old*",
    ]);
  });

  it("archives to the end and restores to the end of the active list", () => {
    const archived = applyCategoryOp(cats(), { type: "archive", id: "food" });
    expect(names(archived)).toEqual(["Transport", "Rent", "Food*", "Old*"]);
    const restored = applyCategoryOp(archived, { type: "unarchive", id: "old" });
    expect(names(restored)).toEqual(["Transport", "Rent", "Old", "Food*"]);
    expect(restored.find((c) => c.id === "old")).not.toHaveProperty("archived");
  });

  it("never archives or deletes the last active category", () => {
    const one: LedgerCategory[] = [{ id: "only", name: "Only", order: 0 }];
    expect(applyCategoryOp(one, { type: "archive", id: "only" })).toEqual(one);
    expect(applyCategoryOp(one, { type: "delete", id: "only" })).toEqual(one);
  });

  it("deletes and ignores unknown ids", () => {
    expect(names(applyCategoryOp(cats(), { type: "delete", id: "old" }))).toEqual([
      "Food",
      "Transport",
      "Rent",
    ]);
    expect(applyCategoryOp(cats(), { type: "rename", id: "nope", name: "X" })).toEqual(
      normaliseOrder(cats()),
    );
  });
});

describe("applyCategoryOps — replaying onto a newer server copy", () => {
  it("keeps a concurrent change made by another member", () => {
    const mine = [
      { type: "rename", id: "food", name: "Eating out" },
      { type: "move", id: "rent", toIndex: 0 },
    ] as const;
    // Meanwhile someone else added "Gifts" and archived "transport".
    const server = applyCategoryOps(cats(), [
      { type: "add", id: "gifts", name: "Gifts" },
      { type: "archive", id: "transport" },
    ]);
    expect(names(applyCategoryOps(server, mine))).toEqual([
      "Rent",
      "Eating out",
      "Gifts",
      "Transport*",
      "Old*",
    ]);
  });

  it("skips my add when someone else already added the same name", () => {
    const server = applyCategoryOp(cats(), { type: "add", id: "gifts", name: "Gifts" });
    const result = applyCategoryOps(server, [{ type: "add", id: "gifts-2", name: "gifts" }]);
    expect(result.filter((c) => c.name.toLowerCase() === "gifts")).toHaveLength(1);
  });
});

describe("setBudget", () => {
  it("sets, updates and removes per-currency budgets", () => {
    let list = applyCategoryOp(cats(), {
      type: "setBudget",
      id: "food",
      currency: "JPY",
      amount: 30000,
    });
    list = applyCategoryOp(list, {
      type: "setBudget",
      id: "food",
      currency: "CAD",
      amount: 99.999,
    });
    expect(list[0].budget).toEqual({ JPY: 30000, CAD: 100 });
    list = applyCategoryOp(list, { type: "setBudget", id: "food", currency: "JPY", amount: 25000 });
    expect(list[0].budget).toEqual({ JPY: 25000, CAD: 100 });
    list = applyCategoryOp(list, { type: "setBudget", id: "food", currency: "JPY", amount: null });
    list = applyCategoryOp(list, { type: "setBudget", id: "food", currency: "CAD", amount: null });
    expect(list[0]).not.toHaveProperty("budget");
  });

  it("ignores invalid amounts, currencies and ids", () => {
    const base = normaliseOrder(cats());
    for (const amount of [0, -5, NaN, 2_000_000_000]) {
      expect(
        applyCategoryOp(cats(), { type: "setBudget", id: "food", currency: "JPY", amount }),
      ).toEqual(base);
    }
    expect(
      applyCategoryOp(cats(), {
        type: "setBudget",
        id: "food",
        currency: "XYZ" as never,
        amount: 5,
      }),
    ).toEqual(base);
    expect(
      applyCategoryOp(cats(), { type: "setBudget", id: "nope", currency: "JPY", amount: 5 }),
    ).toEqual(base);
  });

  it("survives replay alongside another member's rename", () => {
    const server = applyCategoryOp(cats(), { type: "rename", id: "food", name: "Eating out" });
    const result = applyCategoryOps(server, [
      { type: "setBudget", id: "food", currency: "JPY", amount: 20000 },
    ]);
    expect(result[0]).toMatchObject({ name: "Eating out", budget: { JPY: 20000 } });
  });
});

describe("hasAnyBudget", () => {
  it("is false with no budgets, empty budgets, or budgets only on archived categories", () => {
    expect(hasAnyBudget(cats())).toBe(false);
    expect(hasAnyBudget([{ id: "food", name: "Food", order: 0, budget: {} }])).toBe(false);
    expect(
      hasAnyBudget([{ id: "old", name: "Old", order: 0, archived: true, budget: { JPY: 5000 } }]),
    ).toBe(false);
  });

  it("is true when an active category has a budget in any currency", () => {
    expect(hasAnyBudget([...cats(), { id: "x", name: "X", order: 4, budget: { EUR: 50 } }])).toBe(
      true,
    );
  });
});

// The month review is answered only by a save that changes the budgets (see
// saveCategoryOpsFn); the Categories window autosaves every edit, so renames and
// reorders mustn't count, while archiving or deleting a budgeted category must.
describe("which category edits change the budgets", () => {
  const budgeted = (): LedgerCategory[] => [
    { id: "food", name: "Food", order: 0, budget: { JPY: 30000 } },
    { id: "transport", name: "Transport", order: 1 },
    { id: "old", name: "Old", order: 2, archived: true, budget: { JPY: 5000 } },
  ];
  const changes = (ops: CategoryOp[]) =>
    budgetsChanged(budgeted(), applyCategoryOps(budgeted(), ops));

  it("ignores renames, reorders, fixed flags and unbudgeted categories", () => {
    expect(changes([{ type: "rename", id: "food", name: "Groceries" }])).toBe(false);
    expect(changes([{ type: "move", id: "food", toIndex: 1 }])).toBe(false);
    expect(changes([{ type: "setFixed", id: "transport", fixed: true }])).toBe(false);
    expect(changes([{ type: "setEmoji", id: "food", emoji: "🍙" }])).toBe(false);
    expect(changes([{ type: "archive", id: "transport" }])).toBe(false);
    expect(changes([])).toBe(false);
  });

  it("sees budget edits and archiving, restoring or deleting a budgeted category", () => {
    expect(changes([{ type: "setBudget", id: "food", currency: "JPY", amount: null }])).toBe(true);
    expect(changes([{ type: "archive", id: "food" }])).toBe(true);
    expect(changes([{ type: "unarchive", id: "old" }])).toBe(true);
    expect(changes([{ type: "delete", id: "food" }])).toBe(true);
  });
});

describe("budget drafts", () => {
  const budgeted = (): LedgerCategory[] => [
    { id: "food", name: "Food", order: 0, budget: { JPY: 30000 } },
    { id: "transport", name: "Transport", order: 1 },
  ];
  const food = budgeted()[0];

  it("shows the draft if touched, else the saved amount, else empty", () => {
    expect(budgetFieldValue({}, food, "JPY")).toBe("30000");
    expect(budgetFieldValue({}, food, "EUR")).toBe("");
    expect(budgetFieldValue({ [budgetDraftKey("food", "JPY")]: "" }, food, "JPY")).toBe("");
  });

  it("accepts empty or valid amounts only", () => {
    expect(budgetFieldError("")).toBeUndefined();
    expect(budgetFieldError("  ")).toBeUndefined();
    expect(budgetFieldError("25,000")).toBeUndefined();
    expect(budgetFieldError("abc")).toMatch(/between 0 and/);
    // Stored to the cent, this would be 0: no budget at all.
    expect(budgetFieldError("0.004")).toMatch(/between 0 and/);
    expect(budgetFieldError("0.005")).toBeUndefined();
    expect(budgetFieldError("0")).toMatch(/between 0 and/);
  });

  it("turns changed fields into setBudget ops, ignoring unchanged and invalid ones", () => {
    expect(
      budgetDraftOps(budgeted(), {
        [budgetDraftKey("food", "JPY")]: "30,000", // unchanged
        [budgetDraftKey("transport", "JPY")]: "8000.555", // new, rounded
        [budgetDraftKey("transport", "EUR")]: "", // empty and never set: nothing
        [budgetDraftKey("food", "EUR")]: "abc", // invalid: nothing
      }),
    ).toEqual([{ type: "setBudget", id: "transport", currency: "JPY", amount: 8000.56 }]);
  });

  it("saves budgets in less common currencies too", () => {
    expect(budgetDraftOps(budgeted(), { [budgetDraftKey("food", "THB")]: "4000" })).toEqual([
      { type: "setBudget", id: "food", currency: "THB", amount: 4000 },
    ]);
  });

  it("clearing a saved budget removes it", () => {
    expect(budgetDraftOps(budgeted(), { [budgetDraftKey("food", "JPY")]: " " })).toEqual([
      { type: "setBudget", id: "food", currency: "JPY", amount: null },
    ]);
  });

  it("prefers the currency most active budgets use, else the fallback", () => {
    expect(preferredBudgetCurrency(budgeted(), "EUR")).toBe("JPY");
    expect(preferredBudgetCurrency(cats(), "EUR")).toBe("EUR");
    expect(
      preferredBudgetCurrency(
        [
          { id: "a", name: "A", order: 0, budget: { USD: 1 } },
          { id: "b", name: "B", order: 1, budget: { USD: 1, JPY: 1 } },
          { id: "c", name: "C", order: 2, archived: true, budget: { JPY: 1 } },
        ],
        "JPY",
      ),
    ).toBe("USD");
  });
});

describe("fixed categories", () => {
  it("guesses fixed costs from whole words in the name", () => {
    for (const name of ["Rent", "Car insurance", "Netflix subscription", "Phone", "Council tax"]) {
      expect(guessFixed(name)).toBe(true);
    }
    for (const name of ["Food", "Rental car", "Taxis", "Gymnastics", ""]) {
      expect(guessFixed(name)).toBe(false);
    }
  });

  it("toggles fixed explicitly, so turning a default off sticks", () => {
    const list: LedgerCategory[] = [
      { id: "food", name: "Food", order: 0 },
      { id: "housing", name: "Housing", order: 1 },
    ];
    const off = applyCategoryOp(list, { type: "setFixed", id: "housing", fixed: false });
    expect(off.find((c) => c.id === "housing")).toMatchObject({ fixed: false });
    expect(isFixedCategory(off.find((c) => c.id === "housing")!)).toBe(false);
    const on = applyCategoryOp(list, { type: "setFixed", id: "food", fixed: true });
    expect(isFixedCategory(on.find((c) => c.id === "food")!)).toBe(true);
  });

  it("never marks a sublog's line fixed: the sublog's own categories decide", () => {
    const list: LedgerCategory[] = [
      { id: "sublog-l1", name: "home", order: 0, sublog: { linkId: "l1" } },
    ];
    expect(applyCategoryOp(list, { type: "setFixed", id: "sublog-l1", fixed: true })).toEqual(list);
    expect(isFixedCategory({ ...list[0], fixed: true })).toBe(false);
  });

  it("stores fixed on add only when it differs from the default", () => {
    const list: LedgerCategory[] = [{ id: "food", name: "Food", order: 0 }];
    const added = applyCategoryOps(list, [
      { type: "add", id: "rent", name: "Rent", fixed: true },
      { type: "add", id: "coffee", name: "Coffee", fixed: false },
      { type: "add", id: "utilities", name: "Utilities", fixed: true },
    ]);
    expect(added.find((c) => c.id === "rent")?.fixed).toBe(true);
    expect(added.find((c) => c.id === "coffee")).not.toHaveProperty("fixed");
    expect(added.find((c) => c.id === "utilities")).not.toHaveProperty("fixed");
  });
});

describe("applyCategoryOp on a linked category (sublog)", () => {
  const linked = (): LedgerCategory[] => [
    { id: "food", name: "food", order: 0 },
    { id: "sublog-biz", name: "business", order: 1, sublog: { linkId: "L1" } },
  ];

  it("won't archive or delete it: only unlinking ends a link", () => {
    expect(
      applyCategoryOp(linked(), { type: "archive", id: "sublog-biz" })[1].archived,
    ).toBeUndefined();
    expect(applyCategoryOp(linked(), { type: "delete", id: "sublog-biz" })).toHaveLength(2);
  });

  it("keeps the link through other edits", () => {
    const renamed = applyCategoryOp(linked(), { type: "rename", id: "sublog-biz", name: "work" });
    expect(renamed[1]).toMatchObject({ name: "work", sublog: { linkId: "L1" } });
    const budgeted = applyCategoryOp(renamed, {
      type: "setBudget",
      id: "sublog-biz",
      currency: "CAD",
      amount: 500,
    });
    expect(budgeted[1].sublog).toEqual({ linkId: "L1" });
    const moved = applyCategoryOp(budgeted, { type: "move", id: "sublog-biz", toIndex: 0 });
    expect(moved[0]).toMatchObject({ id: "sublog-biz", sublog: { linkId: "L1" } });
  });

  it("archives it like any other once unlinked", () => {
    const ended = linked();
    ended[1].sublog = { linkId: "L1", unlinkedAt: {} as never };
    expect(applyCategoryOp(ended, { type: "archive", id: "sublog-biz" })[1].archived).toBe(true);
  });

  it("never deletes a line that was a sublog: its past months hold the sublog's totals", () => {
    const ended = linked();
    ended[1].sublog = { linkId: "L1", unlinkedAt: {} as never };
    expect(applyCategoryOp(ended, { type: "delete", id: "sublog-biz" })).toHaveLength(2);
  });
});

describe("category emoji", () => {
  it("keeps the last emoji typed or picked, whole", () => {
    expect(categoryEmoji("🍙")).toBe("🍙");
    expect(categoryEmoji("🍙🚌")).toBe("🚌");
    expect(categoryEmoji(" 👩‍👩‍👧 ")).toBe("👩‍👩‍👧");
    expect(categoryEmoji("🇯🇵")).toBe("🇯🇵");
    expect(categoryEmoji("food 🍜")).toBe("🍜");
  });

  it("finds none in plain text", () => {
    expect(categoryEmoji("food")).toBeNull();
    expect(categoryEmoji("")).toBeNull();
    expect(categoryEmoji("12")).toBeNull();
  });

  it("sets, replaces and removes a category's emoji", () => {
    const set = applyCategoryOp(cats(), { type: "setEmoji", id: "food", emoji: "🍙" });
    expect(set.find((c) => c.id === "food")?.emoji).toBe("🍙");
    const replaced = applyCategoryOp(set, { type: "setEmoji", id: "food", emoji: "🍜" });
    expect(replaced.find((c) => c.id === "food")?.emoji).toBe("🍜");
    const removed = applyCategoryOp(replaced, { type: "setEmoji", id: "food", emoji: null });
    expect(removed.find((c) => c.id === "food")).not.toHaveProperty("emoji");
  });

  it("adds a category with an emoji, dropping one that isn't", () => {
    const withEmoji = applyCategoryOp(cats(), { type: "add", id: "fun", name: "Fun", emoji: "🎳" });
    expect(withEmoji.find((c) => c.id === "fun")?.emoji).toBe("🎳");
    const withText = applyCategoryOp(cats(), { type: "add", id: "fun", name: "Fun", emoji: "yo" });
    expect(withText.find((c) => c.id === "fun")).not.toHaveProperty("emoji");
  });

  it("skips text that isn't an emoji and unknown ids", () => {
    const list = applyCategoryOp(cats(), { type: "setEmoji", id: "food", emoji: "🍙" });
    expect(applyCategoryOp(list, { type: "setEmoji", id: "food", emoji: "yum" })).toEqual(list);
    expect(applyCategoryOp(list, { type: "setEmoji", id: "nope", emoji: "🍜" })).toEqual(list);
  });
});

describe("newBudgetCurrency", () => {
  const base = {
    budgeted: [],
    typed: [],
    picked: null,
    defaultCurrency: "CAD",
    mine: ["JPY", "THB"],
  };

  it("starts on the log's currency", () => {
    expect(newBudgetCurrency(base)).toBe("CAD");
  });

  it("follows what was typed, then what was picked", () => {
    expect(newBudgetCurrency({ ...base, typed: ["THB"], picked: "JPY" })).toBe("THB");
    expect(newBudgetCurrency({ ...base, picked: "JPY" })).toBe("JPY");
  });

  it("skips currencies already budgeted, to your own next", () => {
    expect(newBudgetCurrency({ ...base, budgeted: ["CAD", "JPY"], picked: "JPY" })).toBe("THB");
  });

  it("falls back to the common ones, and gives up when all are taken", () => {
    expect(newBudgetCurrency({ ...base, budgeted: ["CAD", "JPY", "THB"] })).toBe("USD");
    const all = [
      "CAD",
      "JPY",
      "THB",
      "USD",
      "KRW",
      "CNY",
      "SGD",
      "EUR",
      "GBP",
      "NTD",
      "AUD",
      "MYR",
    ];
    expect(newBudgetCurrency({ ...base, budgeted: all })).toBeUndefined();
  });
});
