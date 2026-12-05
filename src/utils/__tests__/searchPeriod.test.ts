import { describe, expect, it } from "vite-plus/test";
import {
  formatSearchPeriod,
  inSearchPeriod,
  parseSearchPeriod,
  SearchPeriod,
  searchPeriodParams,
  shiftSearchPeriod,
  switchSearchPeriod,
} from "../searchPeriod";

const parse = (search: string) => parseSearchPeriod(new URLSearchParams(search));
const TODAY = "2026-12-05";

describe("parseSearchPeriod", () => {
  it("reads a year, a month or days", () => {
    expect(parse("q=x")).toEqual({ kind: "all" });
    expect(parse("in=2026")).toEqual({ kind: "year", key: "2026" });
    expect(parse("in=2026-11")).toEqual({ kind: "month", key: "2026-11" });
    expect(parse("from=2026-11-03&to=2026-11-20")).toEqual({
      kind: "range",
      from: "2026-11-03",
      to: "2026-11-20",
    });
  });

  it("leaves an end open, and turns a backwards range around", () => {
    expect(parse("from=2026-11-03")).toEqual({ kind: "range", from: "2026-11-03", to: "" });
    expect(parse("to=2026-01-31")).toEqual({ kind: "range", from: "", to: "2026-01-31" });
    expect(parse("from=2026-11-20&to=2026-11-03")).toEqual({
      kind: "range",
      from: "2026-11-03",
      to: "2026-11-20",
    });
    expect(parse("range=")).toEqual({ kind: "range", from: "", to: "" });
  });

  it("is any time for anything it can't read", () => {
    expect(parse("in=26")).toEqual({ kind: "all" });
    expect(parse("in=2026-13")).toEqual({ kind: "all" });
    expect(parse("from=yesterday")).toEqual({ kind: "all" });
  });

  it("round-trips through its params", () => {
    const periods: SearchPeriod[] = [
      { kind: "all" },
      { kind: "year", key: "2025" },
      { kind: "month", key: "2026-02" },
      { kind: "range", from: "2026-01-01", to: "" },
      { kind: "range", from: "", to: "" },
    ];
    for (const p of periods) {
      expect(parseSearchPeriod(new URLSearchParams(searchPeriodParams(p)))).toEqual(p);
    }
  });
});

describe("inSearchPeriod", () => {
  it("checks a day against each kind", () => {
    expect(inSearchPeriod("2026-11-03", { kind: "all" })).toBe(true);
    expect(inSearchPeriod("2026-11-03", { kind: "year", key: "2026" })).toBe(true);
    expect(inSearchPeriod("2025-11-03", { kind: "year", key: "2026" })).toBe(false);
    expect(inSearchPeriod("2026-11-03", { kind: "month", key: "2026-11" })).toBe(true);
    expect(inSearchPeriod("2026-10-31", { kind: "month", key: "2026-11" })).toBe(false);
  });

  it("includes both ends of a range, and an open end runs on", () => {
    const range = { kind: "range", from: "2026-11-03", to: "2026-11-20" } as const;
    expect(inSearchPeriod("2026-11-03", range)).toBe(true);
    expect(inSearchPeriod("2026-11-20", range)).toBe(true);
    expect(inSearchPeriod("2026-11-21", range)).toBe(false);
    expect(inSearchPeriod("2020-01-01", { ...range, from: "" })).toBe(true);
    expect(inSearchPeriod("2030-01-01", { ...range, to: "" })).toBe(true);
  });
});

describe("switchSearchPeriod", () => {
  it("starts from today when coming from any time", () => {
    expect(switchSearchPeriod({ kind: "all" }, "year", TODAY)).toEqual({
      kind: "year",
      key: "2026",
    });
    expect(switchSearchPeriod({ kind: "all" }, "month", TODAY)).toEqual({
      kind: "month",
      key: "2026-12",
    });
    expect(switchSearchPeriod({ kind: "all" }, "range", TODAY)).toEqual({
      kind: "range",
      from: "",
      to: "",
    });
  });

  it("keeps your place", () => {
    const march = { kind: "month", key: "2025-03" } as const;
    expect(switchSearchPeriod(march, "year", TODAY)).toEqual({ kind: "year", key: "2025" });
    expect(switchSearchPeriod(march, "range", TODAY)).toEqual({
      kind: "range",
      from: "2025-03-01",
      to: "2025-03-31",
    });
    // A past year's month is its December; this year's is this month.
    expect(switchSearchPeriod({ kind: "year", key: "2025" }, "month", TODAY)).toEqual({
      kind: "month",
      key: "2025-12",
    });
    expect(switchSearchPeriod({ kind: "year", key: "2026" }, "month", TODAY)).toEqual({
      kind: "month",
      key: "2026-12",
    });
    expect(switchSearchPeriod({ kind: "year", key: "2025" }, "range", TODAY)).toEqual({
      kind: "range",
      from: "2025-01-01",
      to: "2025-12-31",
    });
    expect(
      switchSearchPeriod({ kind: "range", from: "2024-02-10", to: "" }, "month", TODAY),
    ).toEqual({ kind: "month", key: "2024-02" });
    expect(switchSearchPeriod(march, "all", TODAY)).toEqual({ kind: "all" });
  });
});

describe("shiftSearchPeriod / formatSearchPeriod", () => {
  it("steps a year or a month", () => {
    expect(shiftSearchPeriod({ kind: "year", key: "2026" }, -1)).toEqual({
      kind: "year",
      key: "2025",
    });
    expect(shiftSearchPeriod({ kind: "month", key: "2026-01" }, -1)).toEqual({
      kind: "month",
      key: "2025-12",
    });
    expect(formatSearchPeriod({ kind: "year", key: "2026" })).toBe("2026");
    expect(formatSearchPeriod({ kind: "month", key: "2026-11" })).toMatch(/nov.*2026/i);
  });
});
