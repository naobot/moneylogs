import { describe, expect, it } from "vite-plus/test";
import type { Goal, GoalInput } from "@/types/goal";
import type { LedgerCategory } from "@/types/ledger";
import {
  arrangeGoals,
  atThatPace,
  completeSpan,
  isPartlyCovered,
  roundFigure,
  suggestedLimits,
  limitReferences,
  baselineLabel,
  outcomeWords,
  goalSentence,
  periodLabel,
  presetOf,
  progressDetail,
  scopeLabel,
} from "@/utils/goals";
import { resolvePreset } from "../../../functions/src/goalPlan";

const DMY = { clock: "24h", dateOrder: "dmy" } as never;
const TODAY = "2026-12-28";
const categories = [
  { id: "food", name: "Eating out", order: 0 },
  { id: "coffee", name: "Coffee", order: 1 },
] as LedgerCategory[];

const goal = (extra: Partial<GoalInput> = {}): GoalInput => ({
  ledgerId: "l1",
  scope: { kind: "total" },
  currency: "JPY",
  period: resolvePreset("nextMonth", TODAY),
  target: { kind: "amount", amount: 30000 },
  ...extra,
});

describe("periodLabel", () => {
  it("names months, quarters and years, with the year only when it isn't this one", () => {
    expect(periodLabel(resolvePreset("thisMonth", TODAY), TODAY)).toBe("december");
    expect(periodLabel(resolvePreset("nextMonth", TODAY), TODAY)).toBe("january 2027");
    expect(periodLabel(resolvePreset("thisQuarter", TODAY), TODAY)).toBe("oct–dec");
    expect(periodLabel(resolvePreset("nextQuarter", TODAY), TODAY)).toBe("jan–mar 2027");
    expect(periodLabel(resolvePreset("nextYear", TODAY), TODAY)).toBe("2027");
  });

  it("gives other periods their dates, in the viewer's date order", () => {
    expect(periodLabel(resolvePreset("restOfMonth", TODAY), TODAY, DMY)).toBe("28 dec – 31 dec");
    expect(
      periodLabel({ kind: "custom", start: "2026-12-28", end: "2027-02-28" }, TODAY, DMY),
    ).toBe("28 dec – 28 feb 2027");
    expect(periodLabel({ kind: "custom", start: TODAY, end: TODAY }, TODAY, DMY)).toBe("28 dec");
  });
});

describe("presetOf", () => {
  it("finds the preset a period came from, and none for own dates", () => {
    expect(presetOf(resolvePreset("restOfYear", TODAY), TODAY)).toBe("restOfMonth");
    expect(presetOf(resolvePreset("nextYear", TODAY), TODAY)).toBe("nextYear");
    expect(presetOf({ kind: "custom", start: TODAY, end: "2027-01-10" }, TODAY)).toBeNull();
  });
});

describe("goal sentences", () => {
  it("say what counts and its limit", () => {
    expect(goalSentence(goal(), categories, TODAY)).toBe("all spending under 30,000 JPY");
    expect(
      goalSentence(
        goal({ scope: { kind: "categories", categoryIds: ["food", "coffee"] } }),
        categories,
        TODAY,
      ),
    ).toBe("Eating out + Coffee under 30,000 JPY");
    expect(
      goalSentence(goal({ scope: { kind: "keyword", query: " blue bottle " } }), categories, TODAY),
    ).toBe("“blue bottle” under 30,000 JPY");
  });

  it("name what a percentage compares with", () => {
    const relative = goal({
      scope: { kind: "total", everydayOnly: true },
      target: { kind: "relative", percent: 80, baseline: "previous" },
    });
    expect(baselineLabel(relative, TODAY)).toBe("december");
    expect(goalSentence(relative, categories, TODAY)).toBe(
      "everyday spending under 80% of december",
    );
    const lastYear = goal({ target: { kind: "relative", percent: 90, baseline: "lastYear" } });
    expect(goalSentence(lastYear, categories, TODAY)).toBe("all spending under 90% of january");
  });

  it("call a category that's gone by what resolveCategory says", () => {
    expect(scopeLabel({ kind: "categories", categoryIds: ["food"] }, categories)).toBe(
      "Eating out",
    );
  });
});

describe("progressDetail", () => {
  const period = resolvePreset("thisMonth", TODAY);
  const base = { spent: 0, limit: 1000, share: 0, elapsedShare: 0.9, daysLeft: 4 } as const;

  it("says how a running goal is going and what's left", () => {
    expect(progressDetail({ ...base, phase: "running", state: "onTrack" }, period, "JPY")).toBe(
      "on track · 4 days left",
    );
    expect(
      progressDetail({ ...base, phase: "running", state: "ahead", daysLeft: 1 }, period, "JPY"),
    ).toBe("ahead of pace · last day");
    expect(
      progressDetail({ ...base, phase: "running", state: "over", spent: 1250.5 }, period, "JPY"),
    ).toBe("250.5 JPY over · 4 days left");
  });

  it("says an ended goal still counts late entries until it closes", () => {
    expect(
      progressDetail({ ...base, phase: "ended", state: "onTrack", daysLeft: 0 }, period, "JPY"),
    ).toBe("on track · ended · late entries still count today");
  });

  it("says when an upcoming goal starts, and when there's nothing to compare with", () => {
    const next = resolvePreset("nextMonth", TODAY);
    expect(progressDetail({ ...base, phase: "upcoming", state: "onTrack" }, next, "JPY", DMY)).toBe(
      "starts 1 jan",
    );
    expect(
      progressDetail({ ...base, phase: "running", state: "onTrack", limit: null }, period, "JPY"),
    ).toBe("nothing to compare with yet · 4 days left");
  });
});

describe("arrangeGoals", () => {
  const g = (id: string, end: string, result?: boolean) =>
    ({
      ...goal(),
      id,
      period: { kind: "custom", start: "2026-12-01", end },
      ...(result ? { result: { status: "met", spent: 1, limit: 2 } } : {}),
    }) as unknown as Goal;

  it("puts open goals ending soonest first and past ones newest first", () => {
    const { open, past } = arrangeGoals([
      g("a", "2027-03-31"),
      g("b", "2026-12-31"),
      g("c", "2026-10-31", true),
      g("d", "2026-11-30", true),
    ]);
    expect(open.map((x) => x.id)).toEqual(["b", "a"]);
    expect(past.map((x) => x.id)).toEqual(["d", "c"]);
  });
});

describe("outcomeWords", () => {
  it("says why a void goal ended", () => {
    expect(outcomeWords({ status: "met" })).toBe("✓ met");
    expect(outcomeWords({ status: "void" })).toBe("ended with its log");
    expect(outcomeWords({ status: "void", voidReason: "log" })).toBe("ended with its log");
    expect(outcomeWords({ status: "void", voidReason: "baseline" })).toBe(
      "nothing to compare with",
    );
  });
});

describe("limitReferences", () => {
  const today = "2026-12-28";

  it("a month: the one before and a year before, as a percentage would", () => {
    expect(
      limitReferences({ kind: "month", start: "2027-01-01", end: "2027-01-31" }, today),
    ).toEqual([
      { key: "previous", start: "2026-12-01", end: "2026-12-31" },
      { key: "lastYear", start: "2026-01-01", end: "2026-01-31" },
    ]);
  });

  it("a year: only the one before", () => {
    expect(
      limitReferences({ kind: "year", start: "2027-01-01", end: "2027-12-31" }, today),
    ).toEqual([{ key: "previous", start: "2026-01-01", end: "2026-12-31" }]);
  });

  it("the rest of a month, or your own dates: the last whole month", () => {
    const lastMonth = [{ key: "lastMonth", start: "2026-11-01", end: "2026-11-30" }];
    expect(limitReferences({ kind: "rest", start: today, end: "2026-12-31" }, today)).toEqual(
      lastMonth,
    );
    expect(
      limitReferences({ kind: "custom", start: "2027-01-10", end: "2027-02-20" }, today),
    ).toEqual(lastMonth);
    // January: the last whole month is the year before's December.
    expect(
      limitReferences({ kind: "rest", start: "2027-01-05", end: "2027-01-31" }, "2027-01-05"),
    ).toEqual([{ key: "lastMonth", start: "2026-12-01", end: "2026-12-31" }]);
  });
});

describe("atThatPace", () => {
  it("scales a span's spending to the goal's days", () => {
    const november = { start: "2026-11-01", end: "2026-11-30" };
    expect(atThatPace(30000, november, { start: "2026-12-28", end: "2026-12-31" })).toBe(4000);
    expect(atThatPace(30000, november, { start: "2027-01-01", end: "2027-02-14" })).toBe(45000);
  });
});

describe("coverage of a reference span", () => {
  const year2026 = { start: "2026-01-01", end: "2026-12-31" };
  const today = "2026-12-29";

  it("a log with data from october: 2026 is partly covered, oct–nov are complete", () => {
    expect(isPartlyCovered(year2026, "2026-10")).toBe(true);
    expect(completeSpan(year2026, "2026-10", today)).toEqual({
      start: "2026-10-01",
      end: "2026-11-30",
    });
  });

  it("a log with data from before the span covers it whole", () => {
    expect(isPartlyCovered(year2026, "2025-06")).toBe(false);
    expect(isPartlyCovered(year2026, "2026-01")).toBe(false);
    expect(completeSpan(year2026, "2025-06", today)).toEqual({
      start: "2026-01-01",
      end: "2026-11-30",
    });
  });

  it("no whole month yet, or no data at all", () => {
    expect(completeSpan(year2026, "2026-12", today)).toBeNull();
    expect(completeSpan(year2026, null, today)).toBeNull();
    expect(isPartlyCovered(year2026, null)).toBe(false);
    // Data only from after the span: not partly covered, just empty.
    expect(isPartlyCovered({ start: "2026-01-01", end: "2026-01-31" }, "2026-10")).toBe(false);
  });
});

describe("suggested limits", () => {
  it("rounds to three significant digits", () => {
    expect(roundFigure(541234)).toBe(541000);
    expect(roundFigure(5467)).toBe(5470);
    expect(roundFigure(54.678)).toBe(54.7);
    expect(roundFigure(0)).toBe(0);
  });

  it("same pace, 10% less, 20% less", () => {
    expect(suggestedLimits(540000)).toEqual([
      { label: "same pace", amount: 540000 },
      { label: "10% less", amount: 486000 },
      { label: "20% less", amount: 432000 },
    ]);
    expect(suggestedLimits(0)).toEqual([]);
  });
});
