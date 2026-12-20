import { describe, it, expect, beforeEach } from "vite-plus/test";
import type { CurrencyAmounts, LedgerMonth } from "@/types/ledger";
import {
  CHECK_IN_FROM_HOUR,
  checkedInToday,
  dayAmounts,
  daySpending,
  eveningCheckIn,
  everydayMonths,
  LIGHT_MIN_SPEND_DAYS,
  markCheckedIn,
} from "../buddyCheckIn";
import { aggregateMonth } from "../../../../../functions/src/ledgerAggregate";

type Doc = Pick<LedgerMonth, "month" | "byDay">;

/** Month docs from "YYYY-MM-DD" → amounts. */
const docs = (days: Record<string, CurrencyAmounts>): Record<string, Doc> => {
  const out: Record<string, Doc> = {};
  for (const [date, amounts] of Object.entries(days)) {
    const month = date.slice(0, 7);
    out[month] ??= { month, byDay: {} };
    out[month].byDay[date.slice(8, 10)] = amounts;
  }
  return out;
};

const check = (today: string, days: Record<string, CurrencyAmounts>, localHour = 18) => {
  const byMonth = docs(days);
  const month = today.slice(0, 7);
  const prev = `${month.slice(0, 5)}${String(Number(month.slice(5)) - 1).padStart(2, "0")}`;
  return eveningCheckIn({ today, localHour, current: byMonth[month], previous: byMonth[prev] });
};

/** `n` spending days of `amount` CAD, on the days just before the 20th of November. */
const history = (n: number, amount: number, currency: "CAD" | "JPY" = "CAD") =>
  Object.fromEntries(
    Array.from({ length: n }, (_, i) => [
      `2026-11-${String(19 - i).padStart(2, "0")}`,
      { [currency]: amount },
    ]),
  );

describe("dayAmounts", () => {
  it("reads from whichever month doc holds the date", () => {
    const byMonth = docs({ "2026-10-31": { CAD: 5 }, "2026-11-01": { CAD: 7 } });
    const pair = { current: byMonth["2026-11"], previous: byMonth["2026-10"] };
    expect(dayAmounts("2026-10-31", pair)).toEqual({ CAD: 5 });
    expect(dayAmounts("2026-11-01", pair)).toEqual({ CAD: 7 });
    expect(dayAmounts("2026-11-02", pair)).toEqual({});
    expect(dayAmounts("2026-09-30", pair)).toEqual({});
  });
});

describe("eveningCheckIn", () => {
  it("stays quiet before the evening", () => {
    expect(check("2026-11-20", {}, CHECK_IN_FROM_HOUR - 1)).toBeNull();
    expect(check("2026-11-20", {}, CHECK_IN_FROM_HOUR)).toBe("quiet");
  });

  it("never checks in on a shared log", () => {
    const byMonth = docs({ ...history(10, 90), "2026-11-20": { CAD: 1 } });
    const at = { today: "2026-11-20", localHour: 18, current: byMonth["2026-11"] };
    expect(eveningCheckIn(at)).toBe("light");
    expect(eveningCheckIn({ ...at, shared: true })).toBeNull();
    expect(eveningCheckIn({ today: "2026-11-20", localHour: 18, shared: true })).toBeNull();
  });

  it("cheers a day with nothing spent yet, whatever the history", () => {
    expect(check("2026-11-20", {})).toBe("quiet");
    expect(check("2026-11-20", { ...history(10, 50), "2026-11-20": { CAD: 0 } })).toBe("quiet");
  });

  it(`needs ${LIGHT_MIN_SPEND_DAYS} days with spending in the last two weeks to call a day light`, () => {
    const light = (n: number) =>
      check("2026-11-20", { ...history(n, 90), "2026-11-20": { CAD: 1 } });
    expect(light(LIGHT_MIN_SPEND_DAYS - 1)).toBeNull();
    expect(light(LIGHT_MIN_SPEND_DAYS)).toBe("light");
  });

  it("never praises a light day in a log that usually sees little spending", () => {
    // A sublog for the odd purchase: something on five of the last fourteen days.
    expect(check("2026-11-20", { ...history(5, 90), "2026-11-20": { CAD: 5 } })).toBeNull();
    expect(
      daySpending("2026-11-20", {
        current: docs({ ...history(5, 90), "2026-11-20": { CAD: 5 } })["2026-11"],
      }),
    ).toBe("unknown");
  });

  it("ignores spending from before the two weeks", () => {
    const days = {
      ...history(9, 90),
      "2026-11-05": { CAD: 90 }, // 15 days back
      "2026-11-20": { CAD: 1 },
    };
    expect(check("2026-11-20", days)).toBeNull();
    expect(check("2026-11-20", { ...days, "2026-11-06": { CAD: 90 } })).toBe("light");
  });

  it("calls it light at a third of a typical spending day or less", () => {
    expect(check("2026-11-20", { ...history(10, 90), "2026-11-20": { CAD: 30 } })).toBe("light");
    expect(check("2026-11-20", { ...history(10, 90), "2026-11-20": { CAD: 30.01 } })).toBeNull();
  });

  it("averages over the days with spending, not the whole two weeks", () => {
    // 10 days of 90: a typical spending day is 90, not 900 / 14 ≈ 64.
    expect(check("2026-11-20", { ...history(10, 90), "2026-11-20": { CAD: 25 } })).toBe("light");
  });

  it("reaches back into last month", () => {
    const days: Record<string, CurrencyAmounts> = { "2026-11-03": { CAD: 10 } };
    for (const d of ["10-23", "10-24", "10-25", "10-26", "10-27", "10-28", "10-30", "10-31"])
      days[`2026-${d}`] = { CAD: 60 };
    days["2026-11-01"] = { CAD: 60 };
    days["2026-11-02"] = { CAD: 60 };
    expect(check("2026-11-03", days)).toBe("light");
  });

  it("only calls it light when every currency spent today is light", () => {
    const jpy = Object.fromEntries(
      Object.entries(history(10, 90)).map(([day, a]) => [day, { ...a, JPY: 3000 }]),
    );
    expect(check("2026-11-20", { ...jpy, "2026-11-20": { CAD: 5, JPY: 500 } })).toBe("light");
    expect(check("2026-11-20", { ...jpy, "2026-11-20": { CAD: 5, JPY: 2000 } })).toBeNull();
    // A currency spent on only one day has no usual to be under.
    const once = { ...history(10, 90), "2026-11-18": { CAD: 90, JPY: 3000 } };
    expect(check("2026-11-20", { ...once, "2026-11-20": { CAD: 5, JPY: 500 } })).toBeNull();
    // Nothing to compare a new currency against.
    expect(
      check("2026-11-20", { ...history(10, 90), "2026-11-20": { CAD: 5, EUR: 1 } }),
    ).toBeNull();
  });

  it("doesn't ask about a no-spend day when the person spent in another log", () => {
    const at = { today: "2026-11-20", localHour: 18 };
    expect(eveningCheckIn(at)).toBe("quiet");
    expect(eveningCheckIn({ ...at, spentElsewhere: true })).toBeNull();
    // Spending here still counts as usual: the other log doesn't change this one's day.
    const byMonth = docs({ ...history(10, 90), "2026-11-20": { CAD: 1 } });
    expect(eveningCheckIn({ ...at, current: byMonth["2026-11"], spentElsewhere: true })).toBe(
      "light",
    );
  });
});

describe("daySpending", () => {
  const spending = (date: string, days: Record<string, CurrencyAmounts>) => {
    const byMonth = docs(days);
    return daySpending(date, { current: byMonth["2026-11"], previous: byMonth["2026-10"] });
  };

  it("says none when nothing's logged, and unknown without enough history", () => {
    expect(spending("2026-11-20", history(5, 90))).toBe("none");
    const byMonth = docs(history(5, 90));
    expect(
      daySpending("2026-11-20", { current: byMonth["2026-11"] }, { spentElsewhere: true }),
    ).toBe("elsewhere");
    expect(spending("2026-11-20", { ...history(4, 90), "2026-11-20": { CAD: 500 } })).toBe(
      "unknown",
    );
  });

  it("sorts a day into light, usual or heavy against a typical spending day", () => {
    const at = (amount: number) =>
      spending("2026-11-20", { ...history(10, 90), "2026-11-20": { CAD: amount } });
    expect(at(30)).toBe("light");
    expect(at(90)).toBe("usual");
    expect(at(180)).toBe("usual");
    expect(at(181)).toBe("heavy");
  });

  it("calls it heavy when any one currency is", () => {
    const base = { ...history(5, 90), "2026-11-18": { CAD: 90, JPY: 3000 } };
    expect(spending("2026-11-20", { ...base, "2026-11-20": { CAD: 5, JPY: 9000 } })).toBe("heavy");
  });

  it("works for yesterday too", () => {
    const days = { ...history(6, 90, "CAD"), "2026-11-19": { CAD: 400 } };
    expect(spending("2026-11-19", days)).toBe("heavy");
  });
});

describe("check-in record", () => {
  beforeEach(() => localStorage.clear());

  it("remembers the day per log", () => {
    expect(checkedInToday("l1", "2026-11-20")).toBe(false);
    markCheckedIn("l1", "2026-11-20");
    expect(checkedInToday("l1", "2026-11-20")).toBe(true);
    expect(checkedInToday("l2", "2026-11-20")).toBe(false);
    expect(checkedInToday("l1", "2026-11-21")).toBe(false);
  });
});

describe("fixed costs in the day-level signals", () => {
  const categories = [{ id: "food" }, { id: "housing" }]; // housing: fixed by default
  /** A real month summary from entries: [date, category, CAD]. */
  const month = (m: string, rows: Array<[string, string, number]>) => ({
    month: m,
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
  const usualFood: Array<[string, string, number]> = Array.from({ length: 10 }, (_, i) => [
    `2026-11-${String(10 + i).padStart(2, "0")}`,
    "food",
    90,
  ]);

  it("doesn't call rent day heavy", () => {
    const current = month("2026-11", [...usualFood, ["2026-11-20", "housing", 1500]]);
    // As the summary stands, rent day is a heavy day…
    expect(daySpending("2026-11-20", { current })).toBe("heavy");
    // …as the buddy sees it, nothing everyday to judge (but not "none": rent was logged).
    expect(daySpending("2026-11-20", everydayMonths({ current }, categories))).toBe("usual");
    const withFood = month("2026-11", [
      ...usualFood,
      ["2026-11-20", "housing", 1500],
      ["2026-11-20", "food", 30],
    ]);
    expect(daySpending("2026-11-20", { current: withFood })).toBe("heavy");
    expect(daySpending("2026-11-20", everydayMonths({ current: withFood }, categories))).toBe(
      "light",
    );
  });

  it("doesn't ask about a no-spend day when rent was logged", () => {
    const current = month("2026-11", [...usualFood, ["2026-11-20", "housing", 1500]]);
    expect(eveningCheckIn({ today: "2026-11-20", localHour: 18, current, categories })).toBeNull();
    // Nothing at all logged today: it asks.
    expect(
      eveningCheckIn({
        today: "2026-11-20",
        localHour: 18,
        current: month("2026-11", usualFood),
        categories,
      }),
    ).toBe("quiet");
  });

  it("leaves both months as they are when one was summarised before the day split", () => {
    const current = month("2026-11", [...usualFood, ["2026-11-20", "housing", 1500]]);
    const { byDayCategory: _old, ...previous } = month("2026-10", [
      ["2026-10-01", "housing", 1500],
    ]);
    const both = everydayMonths({ current, previous }, categories);
    expect(both.current?.byDay["20"]).toEqual({ CAD: 1500 });
    expect(both.previous?.byDay["01"]).toEqual({ CAD: 1500 });
    // With both split, rent comes out of each.
    const split = everydayMonths(
      { current, previous: month("2026-10", [["2026-10-01", "housing", 1500]]) },
      categories,
    );
    expect(split.current?.byDay["20"]).toEqual({ CAD: 0 });
    expect(split.previous?.totals).toEqual({ CAD: 0 });
  });
});
