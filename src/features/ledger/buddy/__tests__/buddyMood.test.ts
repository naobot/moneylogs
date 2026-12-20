import { describe, it, expect } from "vite-plus/test";
import type { LedgerCategory, LedgerMonth } from "@/types/ledger";
import {
  restingFace,
  buddyMood,
  daySeed,
  isBuddyAsleep,
  moodForChange,
  moodForPace,
  confirmedNoSpendStreak,
  partOfDay,
} from "../buddyMood";
import { FACES, MOOD_SCALE } from "../faces";
import { aggregateMonth } from "../../../../../functions/src/ledgerAggregate";

const TODAY = "2026-11-15"; // halfway through a 30-day month
const budgeted: LedgerCategory[] = [
  { id: "food", name: "Food", order: 0, budget: { CAD: 1000 } },
  { id: "fun", name: "Fun", order: 1 },
];
const unbudgeted: LedgerCategory[] = [{ id: "food", name: "Food", order: 0 }];

const monthDoc = (
  month: string,
  byCategory: Record<string, Record<string, number>>,
  spendDays: string[] = ["15"],
): LedgerMonth => {
  const totals: Record<string, number> = {};
  for (const amounts of Object.values(byCategory)) {
    for (const [cur, n] of Object.entries(amounts)) totals[cur] = (totals[cur] ?? 0) + n;
  }
  // Spread the month's spend over the given days.
  const byDay = Object.fromEntries(
    spendDays.map((dd) => [
      dd,
      Object.fromEntries(Object.entries(totals).map(([c, n]) => [c, n / spendDays.length])),
    ]),
  );
  return {
    month,
    entryCount: spendDays.length,
    totals,
    byCategory,
    byMember: {},
    byDay,
    computedAt: null as never,
  };
};

const moodAt = (
  spentCad: number,
  categories = budgeted,
  extra: Partial<Parameters<typeof buddyMood>[0]> = {},
) =>
  buddyMood({
    ledgerId: "l1",
    categories,
    current: monthDoc("2026-11", { food: { CAD: spentCad } }),
    today: TODAY,
    localHour: 12,
    ...extra,
  });

describe("buddyMood with a budget", () => {
  it.each([
    [150, "delighted"], // pace 0.3
    [325, "happy"], // 0.65
    [460, "content"], // 0.92
    [575, "wary"], // 1.15
    [800, "worried"], // 1.6
    [1200, "alarmed"], // over
  ] as const)("spending %d of 1000 by mid-month is %s", (spent, mood) => {
    expect(moodAt(spent).mood).toBe(mood);
  });

  it("is always alarmed once over budget", () => {
    for (const ledgerId of ["a", "b", "c", "d"]) {
      expect(moodAt(1001, budgeted, { ledgerId }).mood).toBe("alarmed");
    }
  });

  it("goes by the worst budgeted currency", () => {
    const categories: LedgerCategory[] = [
      { id: "food", name: "Food", order: 0, budget: { CAD: 1000, JPY: 10000 } },
    ];
    const state = buddyMood({
      ledgerId: "l1",
      categories,
      current: monthDoc("2026-11", { food: { CAD: 100, JPY: 15000 } }),
      today: TODAY,
      localHour: 12,
    });
    expect(state.mood).toBe("alarmed");
    expect(state.facts.currency).toBe("JPY");
  });

  it("watches budgets in less common currencies", () => {
    const categories: LedgerCategory[] = [
      { id: "food", name: "Food", order: 0, budget: { THB: 10000 } },
    ];
    const state = buddyMood({
      ledgerId: "l1",
      categories,
      current: monthDoc("2026-11", { food: { THB: 12000 } }),
      today: TODAY,
      localHour: 12,
    });
    expect(state.mood).toBe("alarmed");
    expect(state.facts).toMatchObject({ currency: "THB", hasBudget: true });
  });

  it("isn't delighted in the first couple of days", () => {
    const state = buddyMood({
      ledgerId: "l1",
      categories: budgeted,
      current: monthDoc("2026-11", { food: { CAD: 5 } }, ["02"]),
      today: "2026-11-02",
      localHour: 12,
    });
    expect(state.mood).toBe("happy");
  });

  it("hands the bubble what it needs", () => {
    expect(moodAt(460).facts).toMatchObject({
      currency: "CAD",
      hasBudget: true,
      used: 0.46,
      budget: 1000,
      spent: 460,
      daysLeft: 16,
      noSpendDays: 0,
      topCategory: "Food",
    });
  });
});

describe("buddyMood without a budget", () => {
  const withPrevious = (now: number, before: number) =>
    buddyMood({
      ledgerId: "l1",
      categories: unbudgeted,
      current: monthDoc("2026-11", { food: { CAD: now } }),
      previous: monthDoc("2026-10", { food: { CAD: before } }, ["10"]),
      today: TODAY,
      localHour: 12,
    });

  it.each([
    [200, 100, "worried"], // +100%
    [120, 100, "wary"], // +20%
    [100, 100, "content"],
    [80, 100, "happy"], // −20%
    [40, 100, "delighted"], // −60%
  ] as const)("%d now vs %d last month is %s", (now, before, mood) => {
    expect(withPrevious(now, before).mood).toBe(mood);
  });

  it("is content with nothing to compare against", () => {
    expect(moodAt(300, unbudgeted).mood).toBe("content");
    expect(moodAt(300, unbudgeted).facts.hasBudget).toBe(false);
  });
});

describe("buddyMood in a shared log", () => {
  const shared = { shared: true } as const;

  it.each([150, 575, 800, 1200])(
    "stays content at %d of 1000, however the group spends",
    (spent) => {
      expect(moodAt(spent, budgeted, shared).mood).toBe("content");
    },
  );

  it("doesn't compare with last month", () => {
    const state = buddyMood({
      ledgerId: "l1",
      categories: unbudgeted,
      current: monthDoc("2026-11", { food: { CAD: 200 } }),
      previous: monthDoc("2026-10", { food: { CAD: 100 } }, ["10"]),
      today: TODAY,
      localHour: 12,
      ...shared,
    });
    expect(state.mood).toBe("content");
    expect(state.facts.change).toBeNull();
  });

  it("leaves out today's and yesterday's spending", () => {
    const { day, shared: isShared } = moodAt(575, budgeted, shared).facts;
    expect(isShared).toBe(true);
    expect(day?.spending).toBeUndefined();
    expect(day?.yesterday).toBeUndefined();
    expect(moodAt(575).facts.day?.spending).toBeDefined();
  });

  it("still cheers the person's own no-spend days", () => {
    const state = moodAt(1200, budgeted, {
      ...shared,
      confirmedNoSpend: new Set(["2026-11-12", "2026-11-13", "2026-11-14"]),
    });
    expect(state.mood).toBe("happy");
  });

  it("is idle with nothing logged", () => {
    expect(
      buddyMood({ ledgerId: "l1", categories: budgeted, today: TODAY, localHour: 12, ...shared })
        .mood,
    ).toBe("idle");
  });
});

describe("buddyMood quirks", () => {
  it("is idle when nothing's been spent this month", () => {
    expect(
      buddyMood({ ledgerId: "l1", categories: budgeted, today: TODAY, localHour: 12 }).mood,
    ).toBe("idle");
  });

  it("cheers up a step after a few confirmed no-spend days", () => {
    const quiet = {
      ledgerId: "l1",
      categories: budgeted,
      current: monthDoc("2026-11", { food: { CAD: 575 } }, ["10"]), // nothing since the 10th
      today: TODAY,
      localHour: 12,
    };
    const streaky = buddyMood({
      ...quiet,
      confirmedNoSpend: new Set(["2026-11-11", "2026-11-12", "2026-11-13", "2026-11-14"]),
    });
    expect(streaky.facts.noSpendDays).toBe(4);
    expect(streaky.mood).toBe("content"); // wary, one step happier
  });

  it("doesn't count days that were only left unlogged", () => {
    const forgot = buddyMood({
      ledgerId: "l1",
      categories: budgeted,
      current: monthDoc("2026-11", { food: { CAD: 575 } }, ["10"]),
      today: TODAY,
      localHour: 12,
    });
    expect(forgot.facts.noSpendDays).toBe(0);
    expect(forgot.mood).toBe("wary");
  });

  it("gives the same answer all day, for the same ledger", () => {
    const { facts: noon, ...rest } = moodAt(575);
    const { facts: evening, ...restLater } = moodAt(575, budgeted, { localHour: 18 });
    expect(rest).toEqual(restLater);
    expect({ ...noon, day: undefined }).toEqual({ ...evening, day: undefined });
    expect(daySeed("l1", TODAY)).toBe(daySeed("l1", TODAY));
    expect(daySeed("l1", TODAY)).not.toBe(daySeed("l1", "2026-11-16"));
  });

  it("never wobbles more than one step from the plain thresholds", () => {
    for (let pace = 0; pace <= 2; pace += 0.01) {
      const plain = MOOD_SCALE.indexOf(moodForPace(pace));
      for (const jitter of [-0.05, 0.05]) {
        expect(Math.abs(MOOD_SCALE.indexOf(moodForPace(pace, jitter)) - plain)).toBeLessThanOrEqual(
          1,
        );
      }
      const change = pace - 1;
      const plainChange = MOOD_SCALE.indexOf(moodForChange(change));
      expect(
        Math.abs(MOOD_SCALE.indexOf(moodForChange(change, 0.05)) - plainChange),
      ).toBeLessThanOrEqual(1);
    }
  });
});

describe("sleeping", () => {
  it("sleeps from 23:00 until 07:00", () => {
    expect(isBuddyAsleep(22)).toBe(false);
    expect(isBuddyAsleep(23)).toBe(true);
    expect(isBuddyAsleep(3)).toBe(true);
    expect(isBuddyAsleep(6)).toBe(true);
    expect(isBuddyAsleep(7)).toBe(false);
  });

  it("keeps its mood underneath while asleep", () => {
    const state = moodAt(1200, budgeted, { localHour: 2 });
    expect(state.asleep).toBe(true);
    expect(state.mood).toBe("alarmed");
  });
});

describe("confirmedNoSpendStreak", () => {
  const days = new Set(["2026-11-12", "2026-11-13", "2026-11-14"]);

  it("counts back from yesterday while today is still open", () => {
    expect(confirmedNoSpendStreak(days, "2026-11-15")).toBe(3);
  });

  it("counts today once it's confirmed", () => {
    expect(confirmedNoSpendStreak(new Set([...days, "2026-11-15"]), "2026-11-15")).toBe(4);
  });

  it("stops at a day that wasn't confirmed", () => {
    expect(confirmedNoSpendStreak(days, "2026-11-16")).toBe(0);
    expect(confirmedNoSpendStreak(new Set(["2026-11-13", "2026-11-15"]), "2026-11-15")).toBe(1);
  });

  it("crosses into the previous month", () => {
    expect(confirmedNoSpendStreak(new Set(["2026-10-31", "2026-11-01"]), "2026-11-01")).toBe(2);
  });
});

describe("buddyMood with fixed costs", () => {
  const withHousing: LedgerCategory[] = [
    { id: "food", name: "Food", order: 0, budget: { CAD: 600 } },
    { id: "housing", name: "Housing", order: 1, budget: { CAD: 1500 } }, // fixed by default
    { id: "fun", name: "Fun", order: 2, fixed: true }, // custom fixed, no budget
  ];
  const stateOn = (
    byCategory: Record<string, Record<string, number>>,
    today = "2026-11-02",
    categories = withHousing,
  ) =>
    buddyMood({
      ledgerId: "l1",
      categories,
      current: monthDoc("2026-11", byCategory, ["01"]),
      today,
      localHour: 12,
    });

  it("isn't worried by rent paid on the 1st", () => {
    const state = stateOn({ housing: { CAD: 1500 }, food: { CAD: 20 } });
    expect(["delighted", "happy"]).toContain(state.mood);
  });

  it("never names a fixed cost as the favourite", () => {
    expect(
      stateOn({ housing: { CAD: 1500 }, fun: { CAD: 900 }, food: { CAD: 20 } }).facts,
    ).toMatchObject({ topCategory: "Food" });
    expect(stateOn({ housing: { CAD: 1500 } }).facts.topCategory).toBeUndefined();
  });

  it("judges a monthly total after rent, not with it", () => {
    // 2,000 total, rent 1,500 paid: everyday spending of 100 on the 2nd is on pace
    // against what's left (500), though the total is 80% gone.
    const state = buddyMood({
      ledgerId: "l1",
      categories: [
        { id: "food", name: "Food", order: 0 },
        { id: "housing", name: "Housing", order: 1 },
      ],
      monthlyBudget: { CAD: 2000 },
      current: monthDoc("2026-11", { housing: { CAD: 1500 }, food: { CAD: 30 } }, ["01"]),
      previous: monthDoc("2026-10", { housing: { CAD: 1500 } }, ["01"]),
      today: "2026-11-02",
      localHour: 12,
    });
    expect(state.facts).toMatchObject({ budget: 500, spent: 30 });
    expect(["delighted", "happy", "content"]).toContain(state.mood);
    // Everyday spending past what's left after rent is over budget.
    expect(
      buddyMood({
        ledgerId: "l1",
        categories: [
          { id: "food", name: "Food", order: 0 },
          { id: "housing", name: "Housing", order: 1 },
        ],
        monthlyBudget: { CAD: 2000 },
        current: monthDoc("2026-11", { housing: { CAD: 1500 }, food: { CAD: 600 } }, ["01"]),
        today: "2026-11-02",
        localHour: 12,
      }).mood,
    ).toBe("alarmed");
  });

  it("is content when only fixed costs have budgets, even when one runs over", () => {
    const onlyRent: LedgerCategory[] = [
      { id: "food", name: "Food", order: 0 },
      { id: "housing", name: "Housing", order: 1, budget: { CAD: 1500 } },
    ];
    expect(stateOn({ food: { CAD: 5000 } }, "2026-11-01", onlyRent).mood).toBe("content");
    // Fixed costs never move the buddy: rent running over is the bill, not a habit.
    expect(stateOn({ housing: { CAD: 1600 } }, "2026-11-01", onlyRent).mood).toBe("content");
  });
});

describe("day facts", () => {
  it("describes today alongside the month", () => {
    // Nov 15 2026 is a Sunday; spending only on the 15th, with no history before it.
    const { day } = moodAt(300, budgeted, {
      localHour: 19,
      confirmedNoSpend: new Set(["2026-11-14"]),
    }).facts;
    expect(day).toEqual({
      spending: "unknown",
      yesterday: "none",
      noSpend: false,
      weekday: 0,
      month: 11,
      dayOfMonth: 15,
      partOfDay: "evening",
    });
  });

  it("compares today with the days before it", () => {
    const days = ["08", "09", "10", "11", "12", "13", "14", "15"];
    const current = monthDoc("2026-11", { food: { CAD: 800 } }, days); // 100 a day
    expect(moodAt(0, budgeted, { current }).facts.day?.spending).toBe("usual");
  });

  it("adds the season and local news only when given a place", () => {
    expect(moodAt(300).facts.day?.season).toBeUndefined();
    expect(moodAt(300, budgeted, { hemisphere: "north" }).facts.day?.season).toBe("autumn");
    expect(moodAt(300, budgeted, { hemisphere: "south" }).facts.day?.season).toBe("spring");
    const local = { holiday: { today: "Remembrance Day" } };
    expect(moodAt(300, budgeted, { local }).facts.day?.local).toEqual(local);
  });

  it("splits the day into morning, afternoon and evening", () => {
    expect([4, 5, 11, 12, 16, 17, 23].map(partOfDay)).toEqual([
      "evening",
      "morning",
      "morning",
      "afternoon",
      "afternoon",
      "evening",
      "evening",
    ]);
  });
});

describe("restingFace", () => {
  it("rests on the mood's face, or the asleep face at night, stable for the seed", () => {
    expect(FACES.worried.resting).toContain(
      restingFace({ mood: "worried", asleep: false, seed: 7 }),
    );
    expect(FACES.asleep.resting).toContain(restingFace({ mood: "worried", asleep: true, seed: 7 }));
    expect(restingFace({ mood: "happy", asleep: false, seed: 3 })).toBe(
      restingFace({ mood: "happy", asleep: false, seed: 3 }),
    );
  });
});

describe("buddyMood without a budget: this month against last", () => {
  const categories: LedgerCategory[] = [
    { id: "food", name: "Food", order: 0 },
    { id: "housing", name: "Housing", order: 1 },
  ];
  const month = (m: string, rows: Array<[string, string, number]>): LedgerMonth => ({
    month: m,
    computedAt: null as never,
    ...aggregateMonth(
      rows.map(([date, categoryId, amount]) => ({
        amount,
        currency: "CAD",
        categoryId,
        authorUid: "u",
        date,
      })),
    ),
  });

  it("doesn't count rent paid earlier this month than last as spending more", () => {
    // Rent on the 1st this month, the 5th last month; the same food both months.
    const state = buddyMood({
      ledgerId: "l1",
      categories,
      current: month("2026-11", [
        ["2026-11-01", "housing", 1500],
        ["2026-11-02", "food", 100],
      ]),
      previous: month("2026-10", [
        ["2026-10-02", "food", 100],
        ["2026-10-05", "housing", 1500],
      ]),
      today: "2026-11-03",
      localHour: 12,
    });
    expect(state.facts.change).toBe(0);
    expect(state.facts.spent).toBe(100);
  });
});

describe("spending in another log today", () => {
  const today = (extra: Partial<Parameters<typeof buddyMood>[0]> = {}) =>
    buddyMood({ ledgerId: "l1", categories: unbudgeted, today: TODAY, localHour: 18, ...extra })
      .facts.day;

  it("counts as spent whether or not the other log has a title", () => {
    expect(today()?.spending).toBe("none");
    expect(today({ spentElsewhere: true, elsewhereTitle: "Everyday" })).toMatchObject({
      spending: "elsewhere",
      elsewhere: "Everyday",
    });
    const untitled = today({ spentElsewhere: true, elsewhereTitle: null });
    expect(untitled?.spending).toBe("elsewhere");
    expect(untitled?.elsewhere).toBeUndefined();
  });

  it("is left out of shared logs, like the rest of the day's spending", () => {
    const day = today({ shared: true, spentElsewhere: true, elsewhereTitle: "Everyday" });
    expect(day?.spending).toBeUndefined();
    expect(day?.elsewhere).toBeUndefined();
  });
});
