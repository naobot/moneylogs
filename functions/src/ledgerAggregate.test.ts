import { describe, it, expect } from "vite-plus/test";
import {
  affectedMonths,
  aggregateFieldsChanged,
  aggregateMonth,
  everydayByCategory,
  hasDayCategories,
  INCOME_CATEGORY,
  isOneOff,
  ONE_OFF_LINE,
  oneOffsIn,
  PAYMENTS_CATEGORY,
  spendingEffect,
  spendingOf,
  withoutFixedCosts,
  withoutPayments,
} from "./ledgerAggregate";
import type { SplitLog } from "./splitPlan";

const e = (
  amount: number,
  currency: string,
  categoryId: string,
  authorUid: string,
  date: string,
) => ({
  amount,
  currency,
  categoryId,
  authorUid,
  date,
});

describe("aggregateMonth", () => {
  it("totals by currency, category, member and day without converting currencies", () => {
    const agg = aggregateMonth([
      e(1200, "JPY", "food", "alice", "2026-11-01"),
      e(800, "JPY", "food", "bob", "2026-11-01"),
      e(3.5, "CAD", "transport", "alice", "2026-11-08"),
    ]);
    expect(agg).toEqual({
      entryCount: 3,
      totals: { JPY: 2000, CAD: 3.5 },
      byCategory: { food: { JPY: 2000 }, transport: { CAD: 3.5 } },
      byMember: { alice: { JPY: 1200, CAD: 3.5 }, bob: { JPY: 800 } },
      byDay: { "01": { JPY: 2000 }, "08": { CAD: 3.5 } },
      byDayCategory: { "01": { food: { JPY: 2000 } }, "08": { transport: { CAD: 3.5 } } },
    });
  });

  it("rounds away floating-point noise", () => {
    const agg = aggregateMonth([
      e(0.1, "CAD", "a", "u", "2026-11-01"),
      e(0.2, "CAD", "a", "u", "2026-11-01"),
    ]);
    expect(agg.totals.CAD).toBe(0.3);
  });

  it("ignores malformed entries", () => {
    const agg = aggregateMonth([
      e(5, "CAD", "a", "u", "2026-11-01"),
      { amount: -1, currency: "CAD", categoryId: "a", authorUid: "u", date: "2026-11-01" },
      { amount: 5, currency: "CAD", categoryId: "a", authorUid: "u", date: "nope" },
      { amount: 5 },
    ]);
    expect(agg.entryCount).toBe(1);
  });

  it("nets refunds off spending and keeps income apart", () => {
    const agg = aggregateMonth([
      e(1200, "JPY", "food", "alice", "2026-11-01"),
      { ...e(200, "JPY", "food", "alice", "2026-11-01"), kind: "credit" },
      { ...e(500, "JPY", "shopping", "bob", "2026-11-02"), kind: "credit" },
      { ...e(300000, "JPY", INCOME_CATEGORY, "alice", "2026-11-25"), kind: "credit" },
    ]);
    expect(agg).toEqual({
      entryCount: 4,
      totals: { JPY: 500 },
      byCategory: { food: { JPY: 1000 }, shopping: { JPY: -500 } },
      byMember: { alice: { JPY: 1000 }, bob: { JPY: -500 } },
      byDay: { "01": { JPY: 1000 }, "02": { JPY: -500 } },
      byDayCategory: { "01": { food: { JPY: 1000 } }, "02": { shopping: { JPY: -500 } } },
      income: { JPY: 300000 },
    });
  });

  it("counts an income-category entry without kind as ordinary spending", () => {
    // The rules refuse this shape; the aggregate stays sign-safe if one gets in anyway.
    const agg = aggregateMonth([e(10, "CAD", INCOME_CATEGORY, "u", "2026-11-01")]);
    expect(agg.totals).toEqual({ CAD: 10 });
    expect(agg.income).toBeUndefined();
  });

  it("returns an empty aggregate for no entries", () => {
    expect(aggregateMonth([])).toEqual({
      entryCount: 0,
      totals: {},
      byCategory: {},
      byMember: {},
      byDay: {},
    });
  });
});

describe("spendingEffect", () => {
  it("is the amount, minus it for a refund, and nothing for income", () => {
    expect(spendingEffect({ amount: 5, categoryId: "food" })).toBe(5);
    expect(spendingEffect({ amount: 5, categoryId: "food", kind: "credit" })).toBe(-5);
    expect(spendingEffect({ amount: 5, categoryId: INCOME_CATEGORY, kind: "credit" })).toBe(0);
  });
});

describe("aggregateFieldsChanged", () => {
  it("sees a switch between spending and credit", () => {
    const before = {
      amount: 5,
      currency: "CAD",
      categoryId: "a",
      authorUid: "u",
      date: "2026-11-01",
    };
    expect(aggregateFieldsChanged(before, { ...before, kind: "credit" })).toBe(true);
  });

  const base = e(5, "CAD", "food", "u", "2026-11-01");
  it("skips note-only edits", () => {
    expect(
      aggregateFieldsChanged({ ...base, note: "a" } as never, { ...base, note: "b" } as never),
    ).toBe(false);
  });
  it("recomputes on creates, deletes and relevant edits", () => {
    expect(aggregateFieldsChanged(undefined, base)).toBe(true);
    expect(aggregateFieldsChanged(base, undefined)).toBe(true);
    expect(aggregateFieldsChanged(base, { ...base, amount: 6 })).toBe(true);
    expect(aggregateFieldsChanged(base, { ...base, categoryId: "x" })).toBe(true);
    expect(aggregateFieldsChanged(base, { ...base, date: "2026-11-02" })).toBe(true);
  });
});

describe("affectedMonths", () => {
  it("includes both months when an edit moves an entry", () => {
    expect(affectedMonths({ month: "2026-10" }, { month: "2026-11" })).toEqual([
      "2026-10",
      "2026-11",
    ]);
    expect(affectedMonths({ month: "2026-11" }, { month: "2026-11" })).toEqual(["2026-11"]);
    expect(affectedMonths(undefined, { month: "2026-11" })).toEqual(["2026-11"]);
    expect(affectedMonths({ month: "bad" }, undefined)).toEqual([]);
  });
});

describe("payments, paid by and shares", () => {
  const pay = (amount: number, from: string, to: string, day = "10") => ({
    amount,
    currency: "JPY",
    categoryId: PAYMENTS_CATEGORY,
    kind: "payment",
    from,
    to,
    authorUid: from.startsWith("p-") ? to : from,
    date: `2026-12-${day}`,
  });

  it("never counts a payment between members as spending", () => {
    const agg = aggregateMonth([
      e(9000, "JPY", "food", "alice", "2026-12-10"),
      pay(3000, "sam", "alice"),
    ]);
    expect(agg.totals).toEqual({ JPY: 9000 });
    expect(agg.byMember).toEqual({ alice: { JPY: 9000 } });
    expect(agg.byCategory[PAYMENTS_CATEGORY]).toBeUndefined();
    expect(agg.paymentsByDay).toBeUndefined();
    expect(agg.entryCount).toBe(2);
  });

  it("never counts a loan to a placeholder, or their payback, as spending", () => {
    const agg = aggregateMonth([
      pay(10000, "alice", "p-mum00001", "07"),
      pay(4000, "p-mum00001", "alice", "09"),
    ]);
    expect(agg.entryCount).toBe(2);
    expect(agg.totals).toEqual({});
    expect(agg.byCategory).toEqual({});
    expect(agg.byMember).toEqual({});
    expect(agg.paymentsByDay).toBeUndefined();
  });

  it("is nobody's spending when a placeholder paid and it isn't split", () => {
    const agg = aggregateMonth([
      { ...e(9000, "JPY", "food", "alice", "2026-12-10"), paidBy: "p-mum00001" },
    ]);
    expect(agg.entryCount).toBe(1);
    expect(agg.totals).toEqual({});
    expect(agg.byMember).toEqual({});
  });

  it("skips a payment missing a side", () => {
    const agg = aggregateMonth([{ ...pay(10, "alice", "sam"), to: undefined }]);
    expect(agg.entryCount).toBe(0);
  });

  it("spendingEffect follows the same rules", () => {
    expect(spendingEffect(pay(10, "alice", "sam"))).toBe(0);
    expect(spendingEffect(pay(10, "alice", "p-x0000001"))).toBe(0);
    expect(spendingEffect(pay(10, "p-x0000001", "alice"))).toBe(0);
    expect(spendingEffect({ amount: 10, paidBy: "p-x0000001", authorUid: "a" })).toBe(0);
    expect(spendingEffect({ amount: 10, authorUid: "a" })).toBe(10);
    expect(spendingEffect({ amount: 10, kind: "credit", categoryId: "food", authorUid: "a" })).toBe(
      -10,
    );
  });

  it("withoutPayments takes payments back out of a month summarised the old way", () => {
    // A month stored before "your share": payments counted, kept per day.
    const old = {
      entryCount: 2,
      totals: { JPY: 11000 },
      byCategory: { food: { JPY: 1000 }, [PAYMENTS_CATEGORY]: { JPY: 10000 } },
      byMember: { alice: { JPY: 11000 } },
      byDay: { "07": { JPY: 11000 } },
      paymentsByDay: { "07": { JPY: 10000 } },
    };
    const plain = withoutPayments(old);
    expect(plain.totals).toEqual({ JPY: 1000 });
    expect(plain.byDay).toEqual({ "07": { JPY: 1000 } });
    expect(plain.byCategory).toEqual({ food: { JPY: 1000 } });
    expect(withoutPayments(aggregateMonth([e(5, "JPY", "a", "u", "2026-12-01")])).totals).toEqual({
      JPY: 5,
    });
  });

  // Split costs (Dec 2026): your share, whoever paid.
  const split = (parts: Record<string, number>, mode = "equal") => ({ split: { parts, mode } });
  const day = (d: string) => `2026-12-${d}`;
  const solo: SplitLog = {
    split: { on: true, since: "2026-12-01" },
    memberUids: ["me"],
    peopleIds: ["p-mia00001"],
  };

  it("counts each member's share in its category, whoever paid", () => {
    const agg = aggregateMonth([
      // You paid 40 for both of you.
      { ...e(40, "CAD", "food", "me", day("31")), ...split({ me: 1, "p-mia00001": 1 }) },
      // Mia paid 30 for both of you.
      {
        ...e(30, "CAD", "food", "me", day("31")),
        paidBy: "p-mia00001",
        ...split({ me: 1, "p-mia00001": 1 }),
      },
      // Mia paid for your ticket: all yours.
      {
        ...e(24, "CAD", "fun", "me", day("31")),
        paidBy: "p-mia00001",
        ...split({ me: 1 }, "mine"),
      },
      // You settle up: no spending.
      {
        amount: 19,
        currency: "CAD",
        categoryId: PAYMENTS_CATEGORY,
        kind: "payment",
        from: "me",
        to: "p-mia00001",
        authorUid: "me",
        date: day("31"),
      },
    ]);
    expect(agg.totals).toEqual({ CAD: 59 });
    expect(agg.byCategory).toEqual({ food: { CAD: 35 }, fun: { CAD: 24 } });
    expect(agg.byMember).toEqual({ me: { CAD: 59 } });
    expect(agg.byDay).toEqual({ "31": { CAD: 59 } });
    expect(agg.byDayCategory).toEqual({ "31": { food: { CAD: 35 }, fun: { CAD: 24 } } });
  });

  it("shares a member's cost between members, leaving the log's total whole", () => {
    const agg = aggregateMonth([
      { ...e(9000, "JPY", "food", "alice", day("10")), ...split({ alice: 1, sam: 2 }) },
    ]);
    expect(agg.totals).toEqual({ JPY: 9000 });
    expect(agg.byMember).toEqual({ alice: { JPY: 3000 }, sam: { JPY: 6000 } });
  });

  it("nets a refund off by the same shares", () => {
    const agg = aggregateMonth([
      { ...e(40, "CAD", "food", "me", day("02")), ...split({ me: 1, "p-mia00001": 1 }) },
      {
        ...e(10, "CAD", "food", "me", day("03")),
        kind: "credit",
        ...split({ me: 1, "p-mia00001": 1 }),
      },
    ]);
    expect(agg.byCategory).toEqual({ food: { CAD: 15 } });
    expect(agg.byDay).toEqual({ "02": { CAD: 20 }, "03": { CAD: -5 } });
  });

  it("keeps a one-off's share a one-off", () => {
    const agg = aggregateMonth([
      { ...e(300, "CAD", "gifts", "me", day("05")), oneOff: true, ...split({ me: 1, sam: 2 }) },
    ]);
    expect(agg.oneOffByCategory).toEqual({ gifts: { CAD: 300 } });
    expect(agg.byMember).toEqual({ me: { CAD: 100 }, sam: { CAD: 200 } });
    expect(agg.byDayCategory).toEqual({ "05": { [ONE_OFF_LINE]: { CAD: 300 } } });
  });

  it("is nobody's spending when only placeholders share it", () => {
    const agg = aggregateMonth([
      { ...e(50, "CAD", "food", "me", day("05")), ...split({ "p-mia00001": 1 }) },
    ]);
    expect(agg.entryCount).toBe(1);
    expect(agg.totals).toEqual({});
  });

  it("with the log: the default split for an entry not yet stamped", () => {
    const paidByMia = { ...e(30, "CAD", "food", "me", day("31")), paidBy: "p-mia00001" };
    // A solo log's default when someone without an account paid: half each.
    expect(aggregateMonth([paidByMia], { log: solo }).totals).toEqual({ CAD: 15 });
    // Without the log, only a stamped split counts: none yet, so it's Mia's alone.
    expect(aggregateMonth([paidByMia]).totals).toEqual({});
  });

  it("with the log: a stored split outside the split's scope counts as the payer's", () => {
    const before = { ...e(40, "CAD", "food", "me", "2026-11-30"), ...split({ me: 1, sam: 1 }) };
    expect(aggregateMonth([before], { log: solo }).byMember).toEqual({ me: { CAD: 40 } });
    expect(aggregateMonth([before]).byMember).toEqual({ me: { CAD: 20 }, sam: { CAD: 20 } });
  });

  it("counts only the given members", () => {
    const agg = aggregateMonth(
      [{ ...e(9000, "JPY", "food", "alice", day("10")), ...split({ alice: 1, sam: 2 }) }],
      { members: new Set(["sam"]) },
    );
    expect(agg.totals).toEqual({ JPY: 6000 });
    expect(agg.byMember).toEqual({ sam: { JPY: 6000 } });
  });

  it("spendingOf is one member's share", () => {
    const entry = { ...e(10, "JPY", "food", "alice", day("10")), ...split({ alice: 1, sam: 1 }) };
    expect(spendingOf(entry, "alice")).toBe(5);
    expect(spendingOf(entry, "sam")).toBe(5);
    expect(spendingOf(entry, "kai")).toBe(0);
  });

  it("sees payment fields and splits as changes", () => {
    const base = pay(10, "alice", "sam");
    expect(aggregateFieldsChanged(base, { ...base, to: "kai" })).toBe(true);
    const x = e(5, "JPY", "a", "u", "2026-12-01");
    expect(aggregateFieldsChanged(x, { ...x, paidBy: "p-x0000001" })).toBe(true);
    expect(
      aggregateFieldsChanged(
        { ...x, split: { mode: "equal", parts: { a: 1, b: 1 } } } as typeof x,
        { ...x, split: { parts: { b: 1, a: 1 }, mode: "equal" } } as typeof x,
      ),
    ).toBe(false);
    expect(
      aggregateFieldsChanged(x, { ...x, split: { parts: { a: 1 }, mode: "mine" } } as typeof x),
    ).toBe(true);
  });
});

describe("withoutFixedCosts", () => {
  const month = aggregateMonth([
    e(95000, "JPY", "housing", "alice", "2026-11-01"),
    e(1200, "JPY", "food", "alice", "2026-11-01"),
    e(8000, "JPY", "utilities", "alice", "2026-11-05"),
    e(10, "CAD", "food", "alice", "2026-11-05"),
  ]);
  const fixed = new Set(["housing", "utilities"]);

  it("takes fixed costs out of the days and totals, and keeps categories whole", () => {
    const everyday = withoutFixedCosts(month, fixed);
    expect(everyday.byDay).toEqual({ "01": { JPY: 1200 }, "05": { JPY: 0, CAD: 10 } });
    expect(everyday.totals).toEqual({ JPY: 1200, CAD: 10 });
    expect(everyday.byCategory).toEqual(month.byCategory);
    expect(everyday.fixedByDay).toEqual({ "01": { JPY: 95000 }, "05": { JPY: 8000 } });
  });

  it("leaves a month alone with no fixed categories, or no day split", () => {
    expect(withoutFixedCosts(month, new Set()).byDay).toEqual(month.byDay);
    const { byDayCategory: _old, ...before } = month;
    expect(withoutFixedCosts(before, fixed)).toEqual({ ...before, fixedByDay: {} });
  });

  it("knows which months have their days split by category", () => {
    expect(hasDayCategories(month)).toBe(true);
    const { byDayCategory: _old, ...before } = month;
    expect(hasDayCategories(before)).toBe(false);
    expect(hasDayCategories(undefined)).toBe(true);
    expect(hasDayCategories(aggregateMonth([]))).toBe(true);
  });
});

describe("one-offs", () => {
  const oneOff = (amount: number, categoryId: string, date: string, extra = {}) => ({
    ...e(amount, "JPY", categoryId, "alice", date),
    oneOff: true,
    ...extra,
  });

  it("count in every total, and are kept apart per category and under their own day line", () => {
    const agg = aggregateMonth([
      e(1200, "JPY", "shopping", "alice", "2026-11-02"),
      oneOff(150000, "shopping", "2026-11-02"),
    ]);
    expect(agg.totals).toEqual({ JPY: 151200 });
    expect(agg.byCategory).toEqual({ shopping: { JPY: 151200 } });
    expect(agg.byDay).toEqual({ "02": { JPY: 151200 } });
    expect(agg.oneOffByCategory).toEqual({ shopping: { JPY: 150000 } });
    expect(agg.byDayCategory).toEqual({
      "02": { shopping: { JPY: 1200 }, [ONE_OFF_LINE]: { JPY: 150000 } },
    });
  });

  it("are spending or refunds only, never income or a payment", () => {
    expect(isOneOff({ oneOff: true })).toBe(true);
    expect(isOneOff({ oneOff: true, kind: "credit", categoryId: "shopping" })).toBe(true);
    expect(isOneOff({ oneOff: true, kind: "credit", categoryId: INCOME_CATEGORY })).toBe(false);
    expect(isOneOff({ oneOff: true, kind: "payment" })).toBe(false);
    expect(isOneOff({ oneOff: "yes" })).toBe(false);
    const agg = aggregateMonth([
      oneOff(300, INCOME_CATEGORY, "2026-11-02", { kind: "credit" }),
      oneOff(50000, "shopping", "2026-11-02"),
      oneOff(2000, "shopping", "2026-11-03", { kind: "credit" }),
    ]);
    expect(agg.oneOffByCategory).toEqual({ shopping: { JPY: 48000 } });
  });

  it("leave no trace on a month without any", () => {
    const agg = aggregateMonth([e(1200, "JPY", "food", "alice", "2026-11-02")]);
    expect(agg.oneOffByCategory).toBeUndefined();
  });

  it("come out of their categories for budgets, and add up per currency", () => {
    const agg = aggregateMonth([
      e(1200, "JPY", "shopping", "alice", "2026-11-02"),
      oneOff(150000, "shopping", "2026-11-02"),
      oneOff(9000, "fun", "2026-11-04"),
    ]);
    expect(everydayByCategory(agg)).toEqual({ shopping: { JPY: 1200 }, fun: { JPY: 0 } });
    expect(oneOffsIn(agg, "JPY")).toBe(159000);
    expect(oneOffsIn(agg, "CAD")).toBe(0);
    expect(oneOffsIn(null, "JPY")).toBe(0);
  });

  it("leave the buddy's days and totals, like fixed costs, even in a log with none fixed", () => {
    const agg = aggregateMonth([
      e(1200, "JPY", "food", "alice", "2026-11-02"),
      oneOff(150000, "shopping", "2026-11-02"),
      oneOff(9000, "fun", "2026-11-04"),
    ]);
    const everyday = withoutFixedCosts(agg, new Set());
    expect(everyday.totals).toEqual({ JPY: 1200 });
    expect(everyday.byDay).toEqual({ "02": { JPY: 1200 }, "04": { JPY: 0 } });
    // A day with only a one-off was still logged.
    expect(everyday.fixedByDay).toEqual({ "02": { JPY: 150000 }, "04": { JPY: 9000 } });
  });

  it("recompute the month when an entry is marked or unmarked", () => {
    const before = e(150000, "JPY", "shopping", "alice", "2026-11-02");
    expect(aggregateFieldsChanged(before, { ...before, oneOff: true })).toBe(true);
    expect(aggregateFieldsChanged({ ...before, oneOff: true }, before)).toBe(true);
    expect(aggregateFieldsChanged({ ...before, oneOff: true }, { ...before, oneOff: true })).toBe(
      false,
    );
  });
});
