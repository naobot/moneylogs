import { describe, expect, it } from "vite-plus/test";
import {
  availablePresets,
  baselineRange,
  baselineSpent,
  daysBetween,
  goalLimit,
  goalMonths,
  goalOutcome,
  goalProgress,
  GoalEntry,
  keywordSpent,
  GoalInput,
  GoalMonths,
  GoalScope,
  monthsOf,
  resolvePreset,
  spentBetween,
  validateGoal,
} from "./goalPlan";

const goal = (overrides: Partial<GoalInput> = {}): GoalInput => ({
  ledgerId: "l1",
  scope: { kind: "total" },
  currency: "JPY",
  period: { kind: "month", start: "2027-01-01", end: "2027-01-31" },
  target: { kind: "amount", amount: 30000 },
  ...overrides,
});

describe("periods", () => {
  it("resolves presets across a year end", () => {
    const today = "2026-12-28";
    expect(resolvePreset("thisMonth", today)).toEqual({
      kind: "month",
      start: "2026-12-01",
      end: "2026-12-31",
    });
    expect(resolvePreset("nextMonth", today)).toEqual({
      kind: "month",
      start: "2027-01-01",
      end: "2027-01-31",
    });
    expect(resolvePreset("nextQuarter", today)).toEqual({
      kind: "quarter",
      start: "2027-01-01",
      end: "2027-03-31",
    });
    expect(resolvePreset("nextYear", today)).toEqual({
      kind: "year",
      start: "2027-01-01",
      end: "2027-12-31",
    });
    expect(resolvePreset("restOfYear", today)).toEqual({
      kind: "rest",
      start: "2026-12-28",
      end: "2026-12-31",
    });
  });

  it("knows February's length", () => {
    expect(resolvePreset("thisMonth", "2028-02-10").end).toBe("2028-02-29");
    expect(resolvePreset("thisMonth", "2027-02-10").end).toBe("2027-02-28");
  });

  it("offers only presets that start this month or later, without duplicates", () => {
    // In December, the rest of the year is the rest of the month.
    expect(availablePresets("2026-12-28")).toEqual([
      "thisMonth",
      "restOfMonth",
      "nextMonth",
      "nextQuarter",
      "nextYear",
    ]);
    expect(availablePresets("2027-01-01")).toEqual([
      "thisMonth",
      "nextMonth",
      "thisQuarter",
      "nextQuarter",
      "thisYear",
      "nextYear",
    ]);
    expect(availablePresets("2027-04-15")).toContain("thisQuarter");
    expect(availablePresets("2027-05-15")).not.toContain("thisQuarter");
  });

  it("compares with the period before or the same one last year", () => {
    const jan = goal().period;
    expect(baselineRange(jan, "previous")).toEqual({ start: "2026-12-01", end: "2026-12-31" });
    expect(baselineRange(jan, "lastYear")).toEqual({ start: "2026-01-01", end: "2026-01-31" });
    const q1 = resolvePreset("nextQuarter", "2026-12-28");
    expect(baselineRange(q1, "previous")).toEqual({ start: "2026-10-01", end: "2026-12-31" });
    const y = resolvePreset("nextYear", "2026-12-28");
    expect(baselineRange(y, "previous")).toEqual({ start: "2026-01-01", end: "2026-12-31" });
    expect(
      baselineRange({ kind: "rest", start: "2026-12-28", end: "2026-12-31" }, "previous"),
    ).toBe(null);
  });

  it("lists months and counts days", () => {
    expect(monthsOf("2026-11-15", "2027-01-02")).toEqual(["2026-11", "2026-12", "2027-01"]);
    expect(daysBetween("2026-12-28", "2026-12-28")).toBe(1);
    expect(daysBetween("2026-12-28", "2027-01-03")).toBe(7);
  });
});

describe("validateGoal", () => {
  const today = "2026-12-28";

  it("accepts the usual goals", () => {
    expect(validateGoal(goal(), today)).toBe(null);
    expect(
      validateGoal(
        goal({ target: { kind: "relative", percent: 80, baseline: "previous" } }),
        today,
      ),
    ).toBe(null);
    expect(
      validateGoal(
        goal({ period: { kind: "custom", start: "2026-12-28", end: "2027-02-28" } }),
        today,
      ),
    ).toBe(null);
  });

  it("refuses starts before this month, unless the goal already exists", () => {
    const early = goal({ period: { kind: "custom", start: "2026-11-30", end: "2027-01-31" } });
    expect(validateGoal(early, today)).toBe("start");
    expect(validateGoal(early, today, { isNew: false })).toBe(null);
  });

  it("refuses misshapen periods", () => {
    expect(
      validateGoal(
        goal({ period: { kind: "month", start: "2027-01-02", end: "2027-01-31" } }),
        today,
      ),
    ).toBe("period");
    expect(
      validateGoal(
        goal({ period: { kind: "quarter", start: "2027-02-01", end: "2027-04-30" } }),
        today,
      ),
    ).toBe("period");
    expect(
      validateGoal(
        goal({ period: { kind: "custom", start: "2027-02-01", end: "2027-01-31" } }),
        today,
      ),
    ).toBe("period");
    expect(
      validateGoal(
        goal({ period: { kind: "custom", start: "2027-02-30", end: "2027-03-31" } }),
        today,
      ),
    ).toBe("period");
    expect(
      validateGoal(
        goal({ period: { kind: "custom", start: "2026-12-01", end: "2027-12-31" } }),
        today,
      ),
    ).toBe("length");
  });

  it("checks the target and scope", () => {
    expect(validateGoal(goal({ target: { kind: "amount", amount: 0 } }), today)).toBe("amount");
    expect(
      validateGoal(
        goal({
          period: { kind: "rest", start: today, end: "2026-12-31" },
          target: { kind: "relative", percent: 80, baseline: "previous" },
        }),
        today,
      ),
    ).toBe("relative");
    expect(
      validateGoal(goal({ target: { kind: "relative", percent: 0, baseline: "previous" } }), today),
    ).toBe("percent");
    expect(validateGoal(goal({ scope: { kind: "categories", categoryIds: [] } }), today)).toBe(
      "categories",
    );
    expect(validateGoal(goal({ currency: "jpy" }), today)).toBe("currency");
    expect(validateGoal(goal({ scope: { kind: "keyword", query: "coffee OR cafe" } }), today)).toBe(
      null,
    );
    expect(validateGoal(goal({ scope: { kind: "keyword", query: "  -  " } }), today)).toBe(
      "keyword",
    );
  });
});

// December 2026, days split by category; November a whole month.
const byMonth: GoalMonths = {
  "2026-11": {
    byCategory: {
      food: { JPY: 30000, USD: 20 },
      housing: { JPY: 80000 },
      __payments: { JPY: 5000 },
      trip: { JPY: 12000 },
    },
    oneOffByCategory: { food: { JPY: 4000 } },
    sublogFixedByCategory: { trip: { JPY: 2000 } },
  },
  "2026-12": {
    byCategory: { food: { JPY: 8500 }, housing: { JPY: 80000 }, trip: { JPY: 3000 } },
    byDayCategory: {
      "01": { housing: { JPY: 80000 } },
      "27": { food: { JPY: 1000 }, __oneoff: { JPY: 6000 } },
      "28": { food: { JPY: 2000 }, trip: { JPY: 2500 }, __fixed: { JPY: 500 } },
      "30": { food: { JPY: -500 } }, // a refund
    },
    oneOffByCategory: { food: { JPY: 6000 } },
    sublogFixedByCategory: { trip: { JPY: 500 } },
  },
};
const fixedIds = new Set(["housing"]);

describe("spentBetween", () => {
  const total = { kind: "total" } as const;
  const everyday = { kind: "total", everydayOnly: true } as const;

  it("counts a whole month without one-offs or payments", () => {
    expect(
      spentBetween({
        start: "2026-11-01",
        end: "2026-11-30",
        scope: total,
        currency: "JPY",
        byMonth,
      }),
    ).toBe(26000 + 80000 + 12000);
  });

  it("leaves fixed costs and sublogs' fixed parts out of everyday goals", () => {
    expect(
      spentBetween({
        start: "2026-11-01",
        end: "2026-11-30",
        scope: everyday,
        currency: "JPY",
        byMonth,
        fixedIds,
      }),
    ).toBe(26000 + 12000 - 2000);
  });

  it("counts part of a month from its days, refunds netting off", () => {
    expect(
      spentBetween({
        start: "2026-12-27",
        end: "2026-12-31",
        scope: total,
        currency: "JPY",
        byMonth,
      }),
    ).toBe(1000 + 2000 + 2500 + 500 - 500);
    expect(
      spentBetween({
        start: "2026-12-27",
        end: "2026-12-31",
        scope: everyday,
        currency: "JPY",
        byMonth,
        fixedIds,
      }),
    ).toBe(1000 + 2000 + 2500 - 500);
  });

  it("counts the same for a whole month and its days", () => {
    const args = { scope: everyday, currency: "JPY", byMonth, fixedIds };
    const whole = spentBetween({ start: "2026-12-01", end: "2026-12-31", ...args });
    const days =
      spentBetween({ start: "2026-12-01", end: "2026-12-15", ...args }) +
      spentBetween({ start: "2026-12-16", end: "2026-12-31", ...args });
    expect(whole).toBe(days);
    const trip = {
      scope: { kind: "categories", categoryIds: ["trip"] } as GoalScope,
      currency: "JPY",
      byMonth,
    };
    expect(spentBetween({ start: "2026-12-01", end: "2026-12-31", ...trip })).toBe(
      spentBetween({ start: "2026-12-02", end: "2026-12-31", ...trip }),
    );
  });

  it("counts only the chosen categories and currency", () => {
    expect(
      spentBetween({
        start: "2026-11-01",
        end: "2026-12-31",
        scope: { kind: "categories", categoryIds: ["food"] },
        currency: "JPY",
        byMonth,
      }),
    ).toBe(26000 + 2500);
    expect(
      spentBetween({
        start: "2026-11-01",
        end: "2026-11-30",
        scope: total,
        currency: "USD",
        byMonth,
      }),
    ).toBe(20);
  });

  it("treats missing months as nothing spent", () => {
    expect(
      spentBetween({
        start: "2027-01-01",
        end: "2027-03-31",
        scope: total,
        currency: "JPY",
        byMonth,
      }),
    ).toBe(0);
  });
});

describe("limits, progress and outcomes", () => {
  const relative = goal({
    period: { kind: "month", start: "2026-12-01", end: "2026-12-31" },
    scope: { kind: "total", everydayOnly: true },
    target: { kind: "relative", percent: 80, baseline: "previous" },
  });

  it("reads the goal's months and its baseline's", () => {
    expect(goalMonths(relative)).toEqual(["2026-11", "2026-12"]);
    expect(goalMonths(goal())).toEqual(["2027-01"]);
  });

  it("takes a percentage of the baseline", () => {
    const base = baselineSpent(relative, byMonth, fixedIds);
    expect(base).toBe(36000);
    expect(goalLimit(relative, base)).toBe(28800);
    expect(goalLimit(relative, 0)).toBe(null);
    expect(goalLimit(goal(), null)).toBe(30000);
  });

  it("reports pace while running", () => {
    const progress = goalProgress({
      goal: goal({
        period: { kind: "month", start: "2026-12-01", end: "2026-12-31" },
        scope: { kind: "categories", categoryIds: ["food"] },
        target: { kind: "amount", amount: 2600 },
      }),
      byMonth,
      today: "2026-12-28",
    });
    expect(progress.phase).toBe("running");
    expect(progress.spent).toBe(2500);
    expect(progress.daysLeft).toBe(4);
    expect(progress.elapsedShare).toBeCloseTo(28 / 31);
    expect(progress.state).toBe("ahead");
  });

  it("says over once spending passes the limit, and nothing before the start", () => {
    const over = goalProgress({
      goal: goal({
        period: { kind: "month", start: "2026-12-01", end: "2026-12-31" },
        target: { kind: "amount", amount: 50000 },
      }),
      byMonth,
      today: "2026-12-28",
    });
    expect(over.state).toBe("over");
    const upcoming = goalProgress({ goal: goal(), byMonth, today: "2026-12-28" });
    expect(upcoming).toMatchObject({ phase: "upcoming", spent: 0, elapsedShare: 0, daysLeft: 31 });
  });

  it("closes as met, missed or void", () => {
    const dec = { kind: "month", start: "2026-12-01", end: "2026-12-31" } as const;
    expect(
      goalOutcome({
        goal: goal({ period: dec, target: { kind: "amount", amount: 90000 } }),
        byMonth,
        logAvailable: true,
      }),
    ).toEqual({ status: "met", spent: 85500, limit: 90000 });
    const tight = { ...relative, target: { ...relative.target, percent: 10 } } as GoalInput;
    expect(goalOutcome({ goal: tight, byMonth, fixedIds, logAvailable: true })).toEqual({
      status: "missed",
      spent: 2500 + 3000 - 500,
      limit: 3600,
    });
    expect(goalOutcome({ goal: relative, byMonth: {}, logAvailable: true })).toMatchObject({
      status: "void",
      voidReason: "baseline",
    });
    expect(goalOutcome({ goal: relative, byMonth, logAvailable: false })).toMatchObject({
      status: "void",
      voidReason: "log",
    });
  });
});

describe("keyword goals", () => {
  const entry = (overrides: Partial<GoalEntry>): GoalEntry => ({
    amount: 500,
    currency: "JPY",
    categoryId: "food",
    date: "2026-12-10",
    note: "Blue Bottle",
    authorUid: "u1",
    ...overrides,
  });
  const entries: GoalEntry[] = [
    entry({}),
    entry({ note: "cafe with Mika", amount: 1200 }),
    entry({ note: "coffee beans", amount: 2000 }),
    entry({ note: "Blue Bottle refund", amount: 200, kind: "credit" }),
    entry({ note: "Blue Bottle mugs", amount: 3000, oneOff: true }),
    entry({ note: "Blue Bottle", amount: 9, currency: "USD" }),
    entry({ note: "Blue Bottle", date: "2027-01-02" }),
    entry({ note: "lunch", categoryId: "coffee" }),
  ];
  const keyword = {
    entries,
    categoryName: (id: string) => (id === "coffee" ? "Coffee" : "Food"),
  };

  it("counts matching spending, refunds off, one-offs and other currencies out", () => {
    const args = { start: "2026-12-01", end: "2026-12-31", currency: "JPY", ...keyword };
    expect(keywordSpent({ ...args, query: '"blue bottle"' })).toBe(500 - 200);
    expect(keywordSpent({ ...args, query: "cafe OR coffee -beans" })).toBe(1200 + 500);
    expect(keywordSpent({ ...args, query: "-" })).toBe(0);
  });

  it("goes through the usual progress", () => {
    const progress = goalProgress({
      goal: goal({
        scope: { kind: "keyword", query: "bottle" },
        period: { kind: "month", start: "2026-12-01", end: "2026-12-31" },
        target: { kind: "amount", amount: 1000 },
      }),
      byMonth: {},
      keyword,
      today: "2026-12-28",
    });
    expect(progress.spent).toBe(300);
    expect(progress.state).toBe("onTrack");
  });
});
