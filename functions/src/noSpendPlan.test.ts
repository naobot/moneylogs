import { describe, expect, it } from "vite-plus/test";
import { noSpendDayToConfirm } from "./noSpendPlan";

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
