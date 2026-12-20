import { describe, expect, it } from "vite-plus/test";
import dayjs from "@/utils/configuredDayjs";
import {
  isSantaHatDay,
  SANTA_HAT,
  SANTA_HAT_IN_APP_UP,
  santaHatLeft,
  withSantaHat,
} from "@/utils/santaHat";

describe("santa hat", () => {
  it.each([
    ["2026-11-30", false],
    ["2026-12-01", true],
    ["2026-12-15", true],
    ["2026-12-21", true],
    ["2026-12-25", true],
    ["2026-12-26", true],
    ["2026-12-27", false],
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

describe("withSantaHat", () => {
  const FULL = Array.from({ length: 30 }, () => "#".repeat(30));
  const EMPTY = Array.from({ length: 30 }, () => ".".repeat(30));
  const left = santaHatLeft(30);

  it("sits on whole cells, the brim as near centred as 13 cells can be", () => {
    expect(left).toBe(9);
    expect(Number.isInteger(santaHatLeft(60))).toBe(true);
  });

  it("is the avatar with room above, the hat's ink drawn and its paper left empty", () => {
    const out = withSantaHat(FULL);
    expect(out).toHaveLength(30 + SANTA_HAT_IN_APP_UP);
    expect(out.every((row) => row.length === 30)).toBe(true);
    SANTA_HAT.forEach((hatRow, y) => {
      for (const [i, cell] of hatRow.split("").entries()) {
        const at = out[y][left + i];
        if (cell === "#") expect(at).toBe("#");
        // Paper hides the avatar under it, in any ink.
        if (cell === "+") expect(at).toBe(".");
        // Clear: the avatar (full) below the top, nothing in the room above.
        if (cell === ".") expect(at).toBe(y < SANTA_HAT_IN_APP_UP ? "." : "#");
      }
    });
    // Below the hat, the avatar as it was.
    expect(out.slice(SANTA_HAT.length)).toEqual(FULL.slice(SANTA_HAT.length - SANTA_HAT_IN_APP_UP));
  });

  it("draws only the hat's ink on an empty avatar", () => {
    const ink = withSantaHat(EMPTY).join("").split("#").length - 1;
    expect(ink).toBe(SANTA_HAT.join("").split("#").length - 1);
  });
});
