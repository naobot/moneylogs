import { describe, expect, it } from "vite-plus/test";
import { hoursShort, reportDeadline, reportsSummary } from "../reportDeadline";

const NOW = Date.parse("2026-12-04T12:00:00.000Z");
const hoursAgo = (h: number) => new Date(NOW - h * 3_600_000).toISOString();

describe("reportDeadline", () => {
  it("counts the hours left in the 24", () => {
    expect(reportDeadline(hoursAgo(5), NOW)).toEqual({
      ageHours: 5,
      leftHours: 19,
      overHours: 0,
      overdue: false,
    });
  });

  it("rounds what's left up, so it never says 0h before it's due", () => {
    expect(reportDeadline(hoursAgo(23.5), NOW)?.leftHours).toBe(1);
  });

  it("is overdue from 24 hours on", () => {
    expect(reportDeadline(hoursAgo(24), NOW)?.overdue).toBe(true);
    expect(reportDeadline(hoursAgo(27), NOW)).toMatchObject({ overHours: 3, leftHours: 0 });
  });

  it("has nothing to say without a report time", () => {
    expect(reportDeadline(null, NOW)).toBeNull();
    expect(reportDeadline("not a date", NOW)).toBeNull();
  });
});

describe("hoursShort", () => {
  it("shortens hours, then days", () => {
    expect(hoursShort(0)).toBe("<1h");
    expect(hoursShort(5)).toBe("5h");
    expect(hoursShort(47)).toBe("47h");
    expect(hoursShort(72)).toBe("3d");
  });
});

describe("reportsSummary", () => {
  it("says none open", () => {
    expect(reportsSummary([], NOW)).toBe("none open");
  });

  it("gives the oldest's age while nothing is overdue", () => {
    expect(reportsSummary([hoursAgo(2), hoursAgo(5)], NOW)).toBe("2 open · oldest 5h");
  });

  it("puts overdue ones first", () => {
    expect(reportsSummary([hoursAgo(2), hoursAgo(30)], NOW)).toBe("2 open · 1 overdue");
  });
});
