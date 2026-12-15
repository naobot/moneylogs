import { describe, expect, it } from "vite-plus/test";
import dayjs from "@/utils/configuredDayjs";
import { isSantaHatDay, SANTA_HAT } from "@/utils/santaHat";

describe("santa hat", () => {
  it.each([
    ["2026-11-30", false],
    ["2026-12-01", true],
    ["2026-12-15", true],
    ["2026-12-21", true],
    ["2026-12-22", false],
    ["2027-01-05", false],
    ["2027-07-10", false],
  ])("%s → %s", (date, expected) => {
    expect(isSantaHatDay(dayjs(date))).toBe(expected);
  });

  it("is ink, paper and clear only, in even rows", () => {
    const width = SANTA_HAT[0].length;
    for (const row of SANTA_HAT) {
      expect(row).toHaveLength(width);
      expect(row).toMatch(/^[#+.]+$/);
    }
  });
});
