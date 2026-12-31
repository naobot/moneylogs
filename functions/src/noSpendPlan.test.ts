import { describe, expect, it } from "vite-plus/test";
import {
  blocksNoSpend,
  isFixedSpend,
  noSpendDayToConfirm,
  startsCountingOnDay,
} from "./noSpendPlan";

const NONE = new Set<string>();
const FIXED = new Set(["housing"]);

const TODAY = "2026-11-30";

describe("noSpendDayToConfirm", () => {
  it("is today when no day is asked for", () => {
    expect(noSpendDayToConfirm(TODAY, undefined)).toEqual({ day: TODAY, isToday: true });
    expect(noSpendDayToConfirm(TODAY, null)).toEqual({ day: TODAY, isToday: true });
  });

  it("takes today or an earlier day of this month", () => {
    expect(noSpendDayToConfirm(TODAY, TODAY)).toEqual({ day: TODAY, isToday: true });
    expect(noSpendDayToConfirm(TODAY, "2026-11-26")).toEqual({ day: "2026-11-26", isToday: false });
    expect(noSpendDayToConfirm(TODAY, "2026-11-01")).toEqual({ day: "2026-11-01", isToday: false });
  });

  it("refuses later days and earlier months", () => {
    expect(noSpendDayToConfirm("2026-11-29", TODAY)).toHaveProperty("refused");
    expect(noSpendDayToConfirm(TODAY, "2026-10-31")).toHaveProperty("refused");
    expect(noSpendDayToConfirm("2026-12-01", "2026-11-30")).toHaveProperty("refused");
  });

  it("refuses anything that isn't a real day", () => {
    for (const bad of ["2026-11-31", "2026-11-5", "26 Nov", 20261126, {}, ""]) {
      expect(noSpendDayToConfirm(TODAY, bad)).toHaveProperty("refused");
    }
  });
});

describe("startsCountingOnDay", () => {
  const lunch = { date: "2026-12-10", amount: 9 };
  it("counts a new entry, or one moved onto the day", () => {
    expect(startsCountingOnDay(undefined, lunch, NONE)).toBe(true);
    expect(startsCountingOnDay({ ...lunch, date: "2026-12-09" }, lunch, NONE)).toBe(true);
    expect(startsCountingOnDay(lunch, { ...lunch, amount: 10 }, NONE)).toBe(false);
  });

  it("waits until a cost someone else paid becomes yours (PR #420 review)", () => {
    const mum = { ...lunch, paidBy: "p-mum0000001" };
    expect(startsCountingOnDay(undefined, mum, NONE)).toBe(false);
    expect(startsCountingOnDay(mum, lunch, NONE)).toBe(true);
    expect(startsCountingOnDay(lunch, mum, NONE)).toBe(false);
  });
});

describe("blocksNoSpend", () => {
  it("is your own spending that day (PR #420 review)", () => {
    expect(blocksNoSpend({ authorUid: "me" }, "me", NONE)).toBe(true);
    expect(blocksNoSpend({ authorUid: "sam" }, "me", NONE)).toBe(false);
    expect(blocksNoSpend({ authorUid: "me", paidBy: "p-mum0000001" }, "me", NONE)).toBe(false);
    // A payment is never spending, whoever made it (split costs, Dec 2026).
    expect(blocksNoSpend({ authorUid: "me", kind: "payment", from: "me" }, "me", NONE)).toBe(false);
    expect(blocksNoSpend({ authorUid: "me", kind: "payment", from: "sam" }, "me", NONE)).toBe(
      false,
    );
  });
});

describe("split costs: your share, whoever paid", () => {
  const half = { parts: { me: 1, "p-mum0000001": 1 }, mode: "equal" };
  it("blocks on a share of yours, whoever paid", () => {
    expect(
      blocksNoSpend({ authorUid: "me", paidBy: "p-mum0000001", split: half }, "me", NONE),
    ).toBe(true);
    expect(blocksNoSpend({ authorUid: "me", split: half }, "me", NONE)).toBe(true);
  });

  it("doesn't on a cost that's all someone else's", () => {
    const theirs = { parts: { "p-mum0000001": 1 }, mode: "shares" };
    expect(blocksNoSpend({ authorUid: "me", split: theirs }, "me", NONE)).toBe(false);
  });

  it("counts once the server stamps a share of yours on a cost someone else paid", () => {
    const mum = { authorUid: "me", date: "2026-12-10", amount: 9, paidBy: "p-mum0000001" };
    expect(startsCountingOnDay(undefined, mum, NONE)).toBe(false);
    expect(startsCountingOnDay(mum, { ...mum, split: half }, NONE)).toBe(true);
  });
});

describe("fixed costs and no-spend days", () => {
  const rent = { authorUid: "me", categoryId: "housing", date: "2026-12-01", amount: 1500 };
  const lunch = { ...rent, categoryId: "food", amount: 9 };

  it("never block one: rent, or a scheduled payment's entry", () => {
    expect(blocksNoSpend(rent, "me", FIXED)).toBe(false);
    expect(blocksNoSpend({ ...lunch, scheduleId: "s1" }, "me", FIXED)).toBe(false);
    expect(blocksNoSpend(lunch, "me", FIXED)).toBe(true);
    // A one-off is spending, even in a fixed category.
    expect(blocksNoSpend({ ...rent, oneOff: true }, "me", FIXED)).toBe(true);
    // Fixed by this log's categories: elsewhere housing may not be.
    expect(blocksNoSpend(rent, "me", NONE)).toBe(true);
  });

  it("never end one, but moving one out of a fixed category does", () => {
    expect(startsCountingOnDay(undefined, rent, FIXED)).toBe(false);
    expect(startsCountingOnDay(rent, lunch, FIXED)).toBe(true);
    expect(startsCountingOnDay(lunch, rent, FIXED)).toBe(false);
    expect(startsCountingOnDay(rent, { ...rent, oneOff: true }, FIXED)).toBe(true);
  });

  it("are only fixed costs and scheduled payments", () => {
    expect(isFixedSpend({ categoryId: "housing" }, FIXED)).toBe(true);
    expect(isFixedSpend({ categoryId: "food", scheduleId: "s1" }, FIXED)).toBe(true);
    expect(isFixedSpend({ categoryId: "food" }, FIXED)).toBe(false);
  });
});
