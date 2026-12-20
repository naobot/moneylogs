import { describe, it, expect } from "vite-plus/test";
import type { CurrencyAmounts, LedgerCategory, LedgerEntry } from "@/types/ledger";
import {
  breakdownSlices,
  budgetLine,
  formatTimes,
  monthPaceLine,
  noSpendLine,
  percentLabels,
  pickShareKnickKnack,
  shareCurrency,
  shareLines,
  shareDayOf,
  shareMonths,
  sublogShareEntries,
  usualDayLine,
} from "../shareLines";
import type { ShareEntry } from "../shareLines";

const ME = "me";
const e = (date: string, amount: number, extra: Partial<LedgerEntry> = {}) =>
  ({
    id: `${date}-${amount}-${Math.random()}`,
    amount,
    currency: "CAD",
    categoryId: "food",
    date,
    month: date.slice(0, 7),
    authorUid: ME,
    authorName: "Me",
    ...extra,
  }) as unknown as LedgerEntry;

// 2026-11-21 is a Saturday; the eight Saturdays before it run back to 2026-09-26.
const SAT = "2026-11-21";
const SATURDAYS = [
  "2026-11-14",
  "2026-11-07",
  "2026-10-31",
  "2026-10-24",
  "2026-10-17",
  "2026-10-10",
  "2026-10-03",
  "2026-09-26",
];

const byDate = (entries: LedgerEntry[]) => {
  const map = new Map<string, number>();
  for (const x of entries) map.set(x.date, (map.get(x.date) ?? 0) + x.amount);
  return map;
};

describe("shareMonths", () => {
  it("covers this month and the two before", () => {
    expect(shareMonths("2026-01-05")).toEqual(["2025-11", "2025-12", "2026-01"]);
  });
});

describe("formatTimes", () => {
  it("rounds down, in half steps below 3", () => {
    expect(formatTimes(1.6)).toBe("1.5×");
    expect(formatTimes(2.99)).toBe("2.5×");
    expect(formatTimes(3.9)).toBe("3×");
    expect(formatTimes(10.2)).toBe("10×");
  });
});

describe("usualDayLine", () => {
  const history = SATURDAYS.map((d) => e(d, 60));

  it("brags in times when today is well under the usual", () => {
    const map = byDate([...history, e(SAT, 20)]);
    expect(
      usualDayLine({ byDate: map, firstDate: "2026-09-01", today: SAT, confirmedToday: false }),
    ).toEqual({ kind: "usual_day", text: "I spent 3× less than on a usual Saturday!" });
  });

  it("uses a percentage for smaller drops, and says nothing for tiny ones", () => {
    const line = (spent: number) =>
      usualDayLine({
        byDate: byDate([...history, e(SAT, spent)]),
        firstDate: "2026-09-01",
        today: SAT,
        confirmedToday: false,
      });
    expect(line(45)?.text).toBe("I spent 25% less than on a usual Saturday!");
    expect(line(55)).toBeNull();
  });

  it("never brags about spending more than usual", () => {
    expect(
      usualDayLine({
        byDate: byDate([...history, e(SAT, 200)]),
        firstDate: "2026-09-01",
        today: SAT,
        confirmedToday: false,
      }),
    ).toBeNull();
  });

  it("only praises a zero day the person confirmed", () => {
    const args = { byDate: byDate(history), firstDate: "2026-09-01", today: SAT };
    expect(usualDayLine({ ...args, confirmedToday: false })).toBeNull();
    expect(usualDayLine({ ...args, confirmedToday: true })?.text).toBe(
      "Spent nothing on a Saturday, when I usually do!",
    );
  });

  it("needs enough weeks of logging, counted from the first entry", () => {
    const map = byDate([...history, e(SAT, 10)]);
    // Since 2026-10-25 only three Saturdays count.
    expect(
      usualDayLine({ byDate: map, firstDate: "2026-10-25", today: SAT, confirmedToday: false }),
    ).toBeNull();
    expect(
      usualDayLine({ byDate: map, firstDate: "2026-10-24", today: SAT, confirmedToday: false }),
    ).not.toBeNull();
    expect(usualDayLine({ byDate: map, firstDate: null, today: SAT, confirmedToday: false })).toBe(
      null,
    );
  });

  it("has nothing to compare with when usual is nothing", () => {
    expect(
      usualDayLine({
        byDate: byDate([e(SAT, 5)]),
        firstDate: "2026-09-01",
        today: SAT,
        confirmedToday: false,
      }),
    ).toBeNull();
  });
});

describe("shareDayOf", () => {
  it("keeps the evening before until the buddy wakes at 07:00", () => {
    expect(shareDayOf("2026-11-22", 0)).toEqual({ day: SAT, word: "yesterday" });
    expect(shareDayOf("2026-11-22", 6)).toEqual({ day: SAT, word: "yesterday" });
    expect(shareDayOf("2026-11-22", 7)).toEqual({ day: "2026-11-22", word: "today" });
    expect(shareDayOf(SAT, 23)).toEqual({ day: SAT, word: "today" });
  });

  it("crosses month and year ends", () => {
    expect(shareDayOf("2027-01-01", 1).day).toBe("2026-12-31");
  });
});

describe("noSpendLine", () => {
  it("names a streak, or just today", () => {
    expect(noSpendLine(new Set([SAT]), SAT)?.text).toBe("Nothing spent today ✓");
    expect(noSpendLine(new Set([SAT, "2026-11-20", "2026-11-19"]), SAT)?.text).toBe(
      "3 no-spend days in a row!",
    );
  });

  it("says nothing unless today is confirmed", () => {
    expect(noSpendLine(new Set(["2026-11-20"]), SAT)).toBeNull();
  });

  it("names the day as the card does", () => {
    expect(noSpendLine(new Set([SAT]), SAT, "yesterday")?.text).toBe("Nothing spent yesterday ✓");
  });
});

describe("monthPaceLine", () => {
  const args = { firstDate: "2026-10-01", today: SAT, currency: "CAD" as const };

  it("compares this month so far with the same point last month", () => {
    const entries = [e("2026-10-05", 100), e("2026-10-25", 500), e("2026-11-05", 70)];
    expect(monthPaceLine({ ...args, entries })?.text).toBe("30% less than this point last month");
  });

  it("needs a real drop", () => {
    const entries = [e("2026-10-05", 100), e("2026-11-05", 95)];
    expect(monthPaceLine({ ...args, entries })).toBeNull();
  });

  it("needs logging from the start of last month", () => {
    const entries = [e("2026-10-10", 100), e("2026-11-05", 10)];
    expect(monthPaceLine({ ...args, firstDate: "2026-10-10", entries })).toBeNull();
  });
});

describe("budgetLine", () => {
  const categories = [
    { id: "food", name: "Food", order: 0, budget: { CAD: 3000 } },
  ] as LedgerCategory[];
  const entries = [e("2026-11-02", 100)];

  it("says on track when the projection fits the budget", () => {
    expect(
      budgetLine({ entries, today: SAT, currency: "CAD", categories, isSoleMember: true })?.text,
    ).toBe("On track to stay under budget this month");
  });

  it("stays quiet in a shared log, where the budget isn't mine alone", () => {
    expect(
      budgetLine({ entries, today: SAT, currency: "CAD", categories, isSoleMember: false }),
    ).toBeNull();
  });

  it("stays quiet without a budget or when heading over", () => {
    expect(
      budgetLine({ entries, today: SAT, currency: "CAD", categories: [], isSoleMember: true }),
    ).toBeNull();
    expect(
      budgetLine({
        entries: [e("2026-11-02", 2900)],
        today: SAT,
        currency: "CAD",
        categories,
        isSoleMember: true,
      }),
    ).toBeNull();
  });
});

describe("shareLines", () => {
  const base = {
    myUid: ME,
    today: SAT,
    currency: "CAD" as const,
    categories: [] as LedgerCategory[],
    noSpendDays: new Set<string>(),
    isSoleMember: false,
  };

  it("only reads my own entries", () => {
    const others = SATURDAYS.map((d) => e(d, 60, { authorUid: "them" }));
    expect(shareLines({ ...base, entries: [...others, e(SAT, 5, { authorUid: "them" })] })).toEqual(
      [],
    );
  });

  it("ranks lines and caps them", () => {
    const entries = [...SATURDAYS.map((d) => e(d, 60)), e("2026-10-02", 900)];
    const lines = shareLines({
      ...base,
      entries,
      noSpendDays: new Set([SAT, "2026-11-20"]),
      categories: [
        { id: "food", name: "Food", order: 0, budget: { CAD: 5000 } },
      ] as LedgerCategory[],
      isSoleMember: true,
    });
    expect(lines.map((l) => l.kind)).toEqual(["usual_day", "no_spend", "month_pace"]);
  });

  it("falls back to a modest line when I logged today", () => {
    expect(shareLines({ ...base, entries: [e(SAT, 20)] })).toEqual([
      { kind: "kept_up", text: "Kept my log up today" },
    ]);
    expect(shareLines({ ...base, entries: [e("2026-11-20", 20)] })).toEqual([]);
  });

  it("covers yesterday after midnight, by name and without the new day's entries", () => {
    const entries = [e(SAT, 20), e("2026-11-22", 500)];
    expect(shareLines({ ...base, entries, dayWord: "yesterday" })).toEqual([
      { kind: "kept_up", text: "Kept my log up yesterday" },
    ]);
  });

  it("never puts an amount on the card", () => {
    const entries = [...SATURDAYS.map((d) => e(d, 61.37)), e(SAT, 12.5), e("2026-10-02", 873.21)];
    const text = shareLines({ ...base, entries, noSpendDays: new Set() })
      .map((l) => l.text)
      .join(" ");
    for (const amount of ["61.37", "12.5", "873.21", "$", "CAD"])
      expect(text).not.toContain(amount);
  });
});

describe("breakdownSlices", () => {
  const categories = "abcdefghijk".split("").map((id, order) => ({
    id,
    name: id.toUpperCase(),
    order,
  })) as LedgerCategory[];
  const args = { myUid: ME, period: { month: "2026-11" }, currency: "CAD" as const, categories };

  it("gives shares and amounts, biggest first, folding the tail into other", () => {
    const entries = [100, 90, 80, 70, 60, 50, 40, 30, 20, 10].map((amount, i) =>
      e("2026-11-03", amount, { categoryId: categories[i].id }),
    );
    const slices = breakdownSlices({ ...args, entries });
    expect(slices.map((s) => s.name)).toEqual([..."ABCDEFGH".split(""), "other"]);
    expect(slices.reduce((sum, s) => sum + s.share, 0)).toBeCloseTo(1);
    expect(slices[0]).toEqual({ id: "a", name: "A", share: 100 / 550, amount: 100 });
    expect(slices.at(-1)).toMatchObject({ id: "other", amount: 30 });
  });

  it("keeps a ninth category rather than calling one category other", () => {
    const entries = [9, 8, 7, 6, 5, 4, 3, 2, 1].map((amount, i) =>
      e("2026-11-03", amount, { categoryId: categories[i].id }),
    );
    expect(breakdownSlices({ ...args, entries }).map((s) => s.name)).toEqual("ABCDEFGHI".split(""));
  });

  it("only counts my entries in that month", () => {
    const entries = [
      e("2026-11-03", 10, { categoryId: "a" }),
      e("2026-11-03", 90, { authorUid: "them", categoryId: "b" }),
      e("2026-10-03", 90, { categoryId: "c" }),
    ];
    expect(breakdownSlices({ ...args, entries })).toEqual([
      { id: "a", name: "A", share: 1, amount: 10 },
    ]);
  });
});

describe("breakdownSlices for a day", () => {
  const categories = [
    { id: "housing", name: "Housing", order: 0 },
    { id: "gym", name: "Gym", order: 1, fixed: true },
    { id: "food", name: "Food", order: 2 },
    { id: "fun", name: "Fun", order: 3 },
  ] as LedgerCategory[];

  it("leaves out fixed costs, by default or by choice, and other days", () => {
    const entries = [
      e(SAT, 1200, { categoryId: "housing" }),
      e(SAT, 50, { categoryId: "gym" }),
      e(SAT, 30, { categoryId: "food" }),
      e(SAT, 10, { categoryId: "fun" }),
      e("2026-11-20", 99, { categoryId: "food" }),
    ];
    const slices = breakdownSlices({
      entries,
      myUid: ME,
      period: { day: SAT },
      currency: "CAD",
      categories,
    });
    expect(slices).toEqual([
      { id: "food", name: "Food", share: 0.75, amount: 30 },
      { id: "fun", name: "Fun", share: 0.25, amount: 10 },
    ]);
  });

  it("keeps fixed costs in a month", () => {
    const entries = [e(SAT, 75, { categoryId: "housing" }), e(SAT, 25, { categoryId: "food" })];
    expect(
      breakdownSlices({
        entries,
        myUid: ME,
        period: { month: "2026-11" },
        currency: "CAD",
        categories,
      }).map((s) => s.id),
    ).toEqual(["housing", "food"]);
  });
});

describe("sublog spending on the parent's cards", () => {
  const LINE = "sublog-L1";
  const parentCategories = [
    { id: "food", name: "Food", order: 0 },
    { id: LINE, name: "Bali", order: 1, sublog: { linkId: "L1" } },
  ] as LedgerCategory[];
  const sublogCategories = [
    { id: "villa", name: "Villa", order: 0, fixed: true },
    { id: "eats", name: "Eats", order: 1 },
  ] as LedgerCategory[];

  it("files my sublog entries under the linked line, from the link's month on", () => {
    const rows = sublogShareEntries({
      entries: [
        e(SAT, 40, { id: "a", categoryId: "eats" }),
        e(SAT, 500, { id: "b", categoryId: "villa" }),
        e(SAT, 7, { id: "c", categoryId: "eats", authorUid: "friend" }),
        e("2026-10-20", 9, { id: "d", categoryId: "eats" }),
      ],
      myUid: ME,
      categoryId: LINE,
      since: "2026-11",
      sublogCategories,
    });
    expect(rows.map((r) => [r.id, r.categoryId, r.fixed])).toEqual([
      [`${LINE}:a`, LINE, false],
      [`${LINE}:b`, LINE, true],
    ]);
  });

  it("puts a sublog's day spending in the day pie, without its fixed costs", () => {
    const fromSublog = sublogShareEntries({
      entries: [
        e(SAT, 30, { id: "a", categoryId: "eats" }),
        e(SAT, 500, { id: "b", categoryId: "villa" }),
      ],
      myUid: ME,
      categoryId: LINE,
      since: "2026-11",
      sublogCategories,
    });
    const slices = breakdownSlices({
      entries: [e(SAT, 10, { categoryId: "food" }), ...fromSublog],
      myUid: ME,
      period: { day: SAT },
      currency: "CAD",
      categories: parentCategories,
    });
    expect(slices).toEqual([
      { id: LINE, name: "Bali", share: 0.75, amount: 30 },
      { id: "food", name: "Food", share: 0.25, amount: 10 },
    ]);
  });

  it("adds my part of the month's roll-ups to the month pie", () => {
    const rollup = (month: string, byMember: Record<string, Record<string, number>>) => ({
      month,
      categoryId: LINE,
      byMember,
    });
    const slices = breakdownSlices({
      entries: [e(SAT, 25, { categoryId: "food" })],
      myUid: ME,
      period: { month: "2026-11" },
      currency: "CAD",
      categories: parentCategories,
      rollups: [
        rollup("2026-11", { [ME]: { CAD: 75, USD: 999 }, friend: { CAD: 1000 } }),
        rollup("2026-10", { [ME]: { CAD: 1000 } }),
      ],
    });
    expect(slices).toEqual([
      { id: LINE, name: "Bali", share: 0.75, amount: 75 },
      { id: "food", name: "Food", share: 0.25, amount: 25 },
    ]);
  });
});

describe("pickShareKnickKnack", () => {
  const seen = { toMillis: () => 1 } as never;

  it("picks among kept items, each equally likely however many copies", () => {
    const finds = [
      { item: "pebble", seenAt: seen },
      { item: "pebble", seenAt: seen },
      { item: "pebble", seenAt: seen },
      { item: "acorn", seenAt: seen },
    ] as never[];
    const picks = new Set([0, 0.49, 0.5, 0.99].map((r) => pickShareKnickKnack(finds, () => r)));
    expect(picks).toEqual(new Set(["pebble", "acorn"]));
  });

  it("skips unopened finds, and is null with none kept", () => {
    expect(pickShareKnickKnack([{ item: "acorn", seenAt: null }] as never[], () => 0)).toBeNull();
    expect(pickShareKnickKnack([], () => 0)).toBeNull();
  });
});

describe("percentLabels", () => {
  it("rounds whole percentages that add up to 100", () => {
    const labels = percentLabels([1 / 3, 1 / 3, 1 / 3]);
    expect(labels).toEqual(["34%", "33%", "33%"]);
  });

  it("gives the biggest remainders the spare points", () => {
    expect(percentLabels([0.455, 0.455, 0.09])).toEqual(["46%", "45%", "9%"]);
  });

  it("says <1% for a slice too small to round up, never 0%", () => {
    expect(percentLabels([0.996, 0.002, 0.002])).toEqual(["100%", "<1%", "<1%"]);
  });

  it("gives one slice 100% and nothing for an empty pie", () => {
    expect(percentLabels([1])).toEqual(["100%"]);
    expect(percentLabels([0])).toEqual([""]);
  });
});

describe("shareCurrency", () => {
  it("picks the currency I spend in most, not where someone else paid (#422)", () => {
    const entries = [
      e("2026-11-01", 10),
      e("2026-11-02", 10),
      e("2026-11-01", 900, { currency: "JPY", paidBy: "p-mum0000001" }),
      e("2026-11-02", 900, { currency: "JPY", paidBy: "p-mum0000001" }),
      e("2026-11-03", 900, { currency: "JPY", paidBy: "p-mum0000001" }),
    ];
    expect(shareCurrency(entries, "USD")).toBe("CAD");
  });

  it("falls back to the log's default when only someone else paid", () => {
    const entries = [e("2026-11-01", 900, { currency: "JPY", paidBy: "p-mum0000001" })];
    expect(shareCurrency(entries, "USD")).toBe("USD");
  });
});

describe("fixed costs and one-offs on the daily card's lines", () => {
  const categories = [
    { id: "food", name: "Food", order: 0 },
    { id: "housing", name: "Housing", order: 1 }, // fixed by default
  ] as LedgerCategory[];
  const base = {
    myUid: ME,
    today: SAT,
    currency: "CAD" as const,
    categories,
    noSpendDays: new Set<string>(),
    isSoleMember: false,
  };
  const kinds = (entries: LedgerEntry[]) => shareLines({ ...base, entries }).map((l) => l.kind);

  it("leave a big rent or one-off Saturday out of a usual Saturday", () => {
    const usual = SATURDAYS.map((d) => e(d, 40));
    // Without the rule, rent and a laptop on past Saturdays made 40 look 2× less than usual.
    expect(
      kinds([
        ...usual,
        e(SATURDAYS[0], 1500, { categoryId: "housing" }),
        e(SATURDAYS[1], 900, { oneOff: true }),
        e(SAT, 40),
      ]),
    ).not.toContain("usual_day");
  });

  it("leave today's one-off out of today", () => {
    const usual = SATURDAYS.map((d) => e(d, 40));
    expect(kinds([...usual, e(SAT, 10), e(SAT, 900, { oneOff: true })])).toContain("usual_day");
  });

  it("leave last month's rent out of this point last month", () => {
    // Rent not paid yet this month: 290 against last month's 1,800 looked 80% lower.
    const entries = [
      e("2026-10-01", 1500, { categoryId: "housing" }),
      e("2026-10-05", 300),
      e("2026-11-05", 290),
    ];
    expect(kinds(entries)).not.toContain("month_pace");
    expect(kinds([e("2026-10-01", 1500), e("2026-10-05", 300), e("2026-11-05", 290)])).toContain(
      "month_pace",
    );
    // A sublog's fixed costs too.
    const sublog = [
      { ...e("2026-10-01", 1500, { categoryId: "sublog-L1" }), fixed: true },
      e("2026-10-05", 300),
      e("2026-11-05", 290),
    ];
    expect(shareLines({ ...base, entries: sublog }).map((l) => l.kind)).not.toContain("month_pace");
  });
});

describe("the budget line with fixed costs", () => {
  it("sets a sublog's fixed costs aside, as the log's meter does", () => {
    const categories = [
      { id: "food", name: "Food", order: 0 },
      { id: "sublog-L1", name: "Home", order: 1, sublog: { linkId: "L1" } },
    ] as LedgerCategory[];
    // Rent on the 2nd in the sublog: as everyday spending it would project way over.
    const entries: ShareEntry[] = [
      { ...e("2026-11-02", 1500, { categoryId: "sublog-L1" }), fixed: true },
      e("2026-11-03", 100),
    ];
    const line = (fixed: boolean) =>
      budgetLine({
        entries: entries.map((x) => ({ ...x, fixed: !!x.fixed && fixed })),
        today: SAT,
        currency: "CAD",
        categories,
        totals: { CAD: 2000 } as CurrencyAmounts,
        isSoleMember: true,
      });
    expect(line(true)?.kind).toBe("budget");
    expect(line(false)).toBeNull();
  });

  it("sets an unbudgeted fixed cost aside at last month's", () => {
    const categories = [
      { id: "food", name: "Food", order: 0 },
      { id: "housing", name: "Housing", order: 1 },
    ] as LedgerCategory[];
    // Rent not paid yet this month: last month's is set aside, so 600 by the 21st heads over.
    const entries = [e("2026-10-01", 1500, { categoryId: "housing" }), e("2026-11-03", 600)];
    expect(
      budgetLine({
        entries,
        today: SAT,
        currency: "CAD",
        categories,
        totals: { CAD: 2000 } as CurrencyAmounts,
        isSoleMember: true,
      }),
    ).toBeNull();
  });
});

describe("a sublog's income and loans on the parent's cards", () => {
  it("stay the sublog's, as in its roll-up", () => {
    const rows = sublogShareEntries({
      entries: [
        e(SAT, 40, { id: "a", categoryId: "eats" }),
        e(SAT, 900, { id: "b", categoryId: "__income", kind: "credit" }),
        e(SAT, 50, { id: "c", categoryId: "__payments", kind: "payment", from: ME, to: "x" }),
      ],
      myUid: ME,
      categoryId: "sublog-L1",
      since: "2026-11",
      sublogCategories: [],
    });
    expect(rows.map((r) => r.id)).toEqual(["sublog-L1:a"]);
  });
});
