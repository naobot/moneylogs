import { describe, expect, it } from "vite-plus/test";
import { blocksNoSpend, noSpendDayToConfirm, startsCountingOnDay } from "./noSpendPlan";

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
    expect(startsCountingOnDay(undefined, lunch)).toBe(true);
    expect(startsCountingOnDay({ ...lunch, date: "2026-12-09" }, lunch)).toBe(true);
    expect(startsCountingOnDay(lunch, { ...lunch, amount: 10 })).toBe(false);
  });

  it("waits until a cost someone else paid becomes yours (PR #420 review)", () => {
    const mum = { ...lunch, paidBy: "p-mum0000001" };
    expect(startsCountingOnDay(undefined, mum)).toBe(false);
    expect(startsCountingOnDay(mum, lunch)).toBe(true);
    expect(startsCountingOnDay(lunch, mum)).toBe(false);
  });
});

describe("blocksNoSpend", () => {
  it("is your own spending that day (PR #420 review)", () => {
    expect(blocksNoSpend({ authorUid: "me" }, "me")).toBe(true);
    expect(blocksNoSpend({ authorUid: "sam" }, "me")).toBe(false);
    expect(blocksNoSpend({ authorUid: "me", paidBy: "p-mum0000001" }, "me")).toBe(false);
    expect(blocksNoSpend({ authorUid: "me", kind: "payment", from: "me" }, "me")).toBe(true);
    expect(blocksNoSpend({ authorUid: "me", kind: "payment", from: "sam" }, "me")).toBe(false);
  });
});
