import { describe, expect, it } from "vite-plus/test";

import {
  formatPeriod,
  isValidPeriod,
  ledgerPeriodPath,
  monthWithin,
  parsePeriod,
  periodMonths,
  periodOf,
  PERIOD_KINDS,
  periodSearchParams,
  shiftPeriod,
  switchPeriod,
  weekDays,
  weekStart,
} from "@/utils/ledgerPeriods";

describe("periodOf", () => {
  it("finds the month, quarter and year of a day or month", () => {
    expect(periodOf("2026-11-19", "month")).toEqual({ kind: "month", key: "2026-11" });
    expect(periodOf("2026-11", "quarter")).toEqual({ kind: "quarter", key: "2026-Q4" });
    expect(periodOf("2026-03-31", "quarter")).toEqual({ kind: "quarter", key: "2026-Q1" });
    expect(periodOf("2026-04", "quarter")).toEqual({ kind: "quarter", key: "2026-Q2" });
    expect(periodOf("2026-07-01", "year")).toEqual({ kind: "year", key: "2026" });
  });
});

describe("periodMonths", () => {
  it("lists each period's months, oldest first", () => {
    expect(periodMonths({ kind: "month", key: "2026-11" })).toEqual(["2026-11"]);
    expect(periodMonths({ kind: "quarter", key: "2026-Q4" })).toEqual([
      "2026-10",
      "2026-11",
      "2026-12",
    ]);
    expect(periodMonths({ kind: "quarter", key: "2026-Q1" })[0]).toBe("2026-01");
    const year = periodMonths({ kind: "year", key: "2026" });
    expect(year).toHaveLength(12);
    expect(year[0]).toBe("2026-01");
    expect(year[11]).toBe("2026-12");
  });
});

describe("shiftPeriod", () => {
  it("steps by the period's own length, across year ends", () => {
    expect(shiftPeriod({ kind: "month", key: "2026-12" }, 1)).toEqual({
      kind: "month",
      key: "2027-01",
    });
    expect(shiftPeriod({ kind: "quarter", key: "2026-Q1" }, -1)).toEqual({
      kind: "quarter",
      key: "2025-Q4",
    });
    expect(shiftPeriod({ kind: "quarter", key: "2026-Q4" }, 1)).toEqual({
      kind: "quarter",
      key: "2027-Q1",
    });
    expect(shiftPeriod({ kind: "year", key: "2026" }, -2)).toEqual({ kind: "year", key: "2024" });
  });
});

describe("formatPeriod", () => {
  it("labels quarters and years", () => {
    expect(formatPeriod({ kind: "quarter", key: "2026-Q4" })).toBe("Q4 2026");
    expect(formatPeriod({ kind: "year", key: "2026" })).toBe("2026");
  });
});

describe("isValidPeriod", () => {
  it("rejects malformed keys", () => {
    expect(isValidPeriod({ kind: "quarter", key: "2026-Q5" })).toBe(false);
    expect(isValidPeriod({ kind: "quarter", key: "2026-Q0" })).toBe(false);
    expect(isValidPeriod({ kind: "year", key: "26" })).toBe(false);
    expect(isValidPeriod({ kind: "month", key: "2026-13" })).toBe(false);
  });
});

describe("monthWithin", () => {
  it("prefers the current month, else the period's last (or first, for future periods)", () => {
    expect(monthWithin({ kind: "quarter", key: "2026-Q4" }, "2026-11")).toBe("2026-11");
    expect(monthWithin({ kind: "quarter", key: "2026-Q2" }, "2026-11")).toBe("2026-06");
    expect(monthWithin({ kind: "year", key: "2027" }, "2026-11")).toBe("2027-01");
  });
});

describe("parsePeriod", () => {
  const params = (s: string) => new URLSearchParams(s);

  it("reads quarter, year or month params, defaulting to the current month", () => {
    expect(parsePeriod(params(""), "2026-11")).toEqual({ kind: "month", key: "2026-11" });
    expect(parsePeriod(params("month=2026-09"), "2026-11")).toEqual({
      kind: "month",
      key: "2026-09",
    });
    expect(parsePeriod(params("quarter=2026-Q3"), "2026-11")).toEqual({
      kind: "quarter",
      key: "2026-Q3",
    });
    expect(parsePeriod(params("year=2025"), "2026-11")).toEqual({ kind: "year", key: "2025" });
    expect(parsePeriod(params("quarter=junk"), "2026-11")).toEqual({
      kind: "month",
      key: "2026-11",
    });
  });

  it("keeps the entries view monthly", () => {
    expect(parsePeriod(params("quarter=2026-Q3"), "2026-11", "entries")).toEqual({
      kind: "month",
      key: "2026-09",
    });
  });
});

describe("periodSearchParams / ledgerPeriodPath", () => {
  it("drops the param for the current month only", () => {
    expect(periodSearchParams({ kind: "month", key: "2026-11" }, "2026-11")).toEqual({});
    expect(periodSearchParams({ kind: "quarter", key: "2026-Q4" }, "2026-11")).toEqual({
      quarter: "2026-Q4",
    });
  });

  it("builds stats and entries paths", () => {
    expect(ledgerPeriodPath("abc", "stats", { kind: "year", key: "2026" }, "2026-11")).toBe(
      "/l/abc/stats?year=2026",
    );
    expect(ledgerPeriodPath("abc", "entries", { kind: "year", key: "2026" }, "2026-11")).toBe(
      "/l/abc",
    );
    expect(ledgerPeriodPath("abc", "entries", { kind: "quarter", key: "2026-Q2" }, "2026-11")).toBe(
      "/l/abc?month=2026-06",
    );
  });
});

describe("weeks", () => {
  it("run Monday to Sunday, keyed by their Monday", () => {
    expect(weekStart("2026-11-26")).toBe("2026-11-23"); // a Thursday
    expect(weekStart("2026-11-29")).toBe("2026-11-23"); // Sunday ends the week
    expect(weekStart("2026-11-30")).toBe("2026-11-30"); // Monday starts the next
    expect(periodOf("2026-11-26", "week")).toEqual({ kind: "week", key: "2026-11-23" });
    // From a month alone: the week the month starts in.
    expect(periodOf("2026-12", "week")).toEqual({ kind: "week", key: "2026-11-30" });
  });

  it("list their days and the months they touch", () => {
    const week = { kind: "week" as const, key: "2026-11-30" };
    expect(weekDays(week)).toEqual([
      "2026-11-30",
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
      "2026-12-06",
    ]);
    expect(periodMonths(week)).toEqual(["2026-11", "2026-12"]);
    expect(monthWithin(week, "2026-12")).toBe("2026-12");
  });

  it("step a week at a time, across month and year ends", () => {
    expect(shiftPeriod({ kind: "week", key: "2026-12-28" }, 1)).toEqual({
      kind: "week",
      key: "2027-01-04",
    });
    expect(shiftPeriod({ kind: "week", key: "2026-11-02" }, -1).key).toBe("2026-10-26");
  });

  it("are only valid from a Monday", () => {
    expect(isValidPeriod({ kind: "week", key: "2026-11-23" })).toBe(true);
    expect(isValidPeriod({ kind: "week", key: "2026-11-24" })).toBe(false);
    expect(isValidPeriod({ kind: "week", key: "2026-13-01" })).toBe(false);
  });

  it("are read from ?week= on stats; the entries view shows a month within", () => {
    const params = new URLSearchParams("week=2026-11-30");
    expect(parsePeriod(params, "2026-12")).toEqual({ kind: "week", key: "2026-11-30" });
    expect(parsePeriod(params, "2026-12", "entries")).toEqual({ kind: "month", key: "2026-12" });
    expect(ledgerPeriodPath("l1", "stats", { kind: "week", key: "2026-11-30" }, "2026-12")).toBe(
      "/l/l1/stats?week=2026-11-30",
    );
  });

  it("are labelled by their first and last day", () => {
    expect(formatPeriod({ kind: "week", key: "2026-11-23" })).toBe("23 Nov – 29 Nov");
  });
});

describe("switchPeriod", () => {
  const today = "2026-11-26";
  it("goes to the week or year around today while you're in it", () => {
    expect(switchPeriod({ kind: "month", key: "2026-11" }, "week", today).key).toBe("2026-11-23");
    expect(switchPeriod({ kind: "week", key: "2026-11-23" }, "year", today).key).toBe("2026");
  });

  it("else to the one around the period's start", () => {
    expect(switchPeriod({ kind: "month", key: "2026-09" }, "week", today).key).toBe("2026-08-31");
    expect(switchPeriod({ kind: "week", key: "2026-08-31" }, "month", today).key).toBe("2026-08");
    expect(PERIOD_KINDS).toEqual(["week", "month", "year"]);
  });
});

describe("the search view", () => {
  it("has no period in its path", () => {
    expect(ledgerPeriodPath("abc", "search", { kind: "year", key: "2026" }, "2026-11")).toBe(
      "/l/abc/search",
    );
  });

  it("reads a month for the views it links back to, like entries", () => {
    expect(parsePeriod(new URLSearchParams("q=coffee&year=2025"), "2026-11", "search")).toEqual({
      kind: "month",
      key: "2025-12",
    });
  });
});
