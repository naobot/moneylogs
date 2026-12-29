import { describe, expect, it } from "vite-plus/test";

import type { Circle } from "@/types/circle";
import type { Goal } from "@/types/goal";
import {
  arrangeCircles,
  circlePhase,
  goalsForCircle,
  linkedNote,
  memberStanding,
  rhythmLabel,
  startsIn,
} from "../circleWords";
import { circleErrorReason, circleErrorText } from "../circleErrors";

const jan = { kind: "month" as const, start: "2027-01-01", end: "2027-01-31" };

describe("rhythmLabel", () => {
  it("says every day, or which day of the week", () => {
    expect(rhythmLabel("daily")).toBe("every day");
    expect(rhythmLabel("weekly", 7)).toBe("sundays");
    expect(rhythmLabel("weekly", 1)).toBe("mondays");
  });
});

describe("memberStanding", () => {
  it("shows on track, ahead of pace or over while it runs", () => {
    // 10 Jan: 9 of 30 days gone, about 30%.
    expect(memberStanding({ share: 20 }, jan, "2027-01-10")).toEqual({
      pct: 20,
      words: "on track",
      over: false,
    });
    expect(memberStanding({ share: 47 }, jan, "2027-01-10").words).toBe("ahead of pace");
    expect(memberStanding({ share: 104 }, jan, "2027-01-10")).toEqual({
      pct: 104,
      words: "over",
      over: true,
    });
  });

  it("has no % before it starts, or without a limit", () => {
    expect(memberStanding({ share: 0 }, jan, "2026-12-28")).toEqual({
      pct: null,
      words: "starts in 4 days",
      over: false,
    });
    expect(memberStanding({ share: null }, jan, "2027-01-10").pct).toBeNull();
  });

  it("says how it came out once the goal has closed", () => {
    expect(memberStanding({ share: 80, outcome: "met" }, jan, "2027-02-01").words).toBe("✓ met");
    expect(memberStanding({ share: 120, outcome: "missed" }, jan, "2027-02-01").over).toBe(true);
  });
});

describe("startsIn", () => {
  it("counts the days to a circle's first", () => {
    expect(startsIn(jan, "2026-12-31")).toBe("starts tomorrow");
    expect(startsIn(jan, "2026-12-28")).toBe("starts in 4 days");
    expect(startsIn(jan, "2027-01-01")).toBe("starts today");
  });
});

describe("circles", () => {
  const c = (id: string, end: string) =>
    ({ id, title: id, period: { ...jan, end } }) as unknown as Circle;

  it("puts open circles first, ending soonest, then ended ones, latest first", () => {
    const { open, ended } = arrangeCircles(
      [c("a", "2027-01-31"), c("b", "2026-11-30"), c("c", "2027-01-15"), c("d", "2026-12-15")],
      "2026-12-28",
    );
    expect(open.map((x) => x.id)).toEqual(["c", "a"]);
    expect(ended.map((x) => x.id)).toEqual(["d", "b"]);
  });

  it("knows its phase", () => {
    expect(circlePhase(jan, "2026-12-31")).toBe("upcoming");
    expect(circlePhase(jan, "2027-01-31")).toBe("running");
    expect(circlePhase(jan, "2027-02-01")).toBe("ended");
  });
});

describe("circle errors", () => {
  it("reads the callable's reason, or a vanished invite", () => {
    expect(
      circleErrorReason({ code: "functions/failed-precondition", details: { reason: "full" } }),
    ).toBe("full");
    expect(circleErrorReason({ code: "functions/not-found" })).toBe("gone");
    expect(circleErrorReason(new Error("x"))).toBeUndefined();
    expect(circleErrorText("tooMany")).toMatch(/10 circles/);
    expect(circleErrorText(undefined)).toMatch(/Try again/);
  });
});

describe("goals and circles", () => {
  const g = (id: string, over: Partial<Goal> = {}) => ({ id, period: jan, ...over }) as Goal;

  it("offers open goals with exactly the circle's days, not one in it already", () => {
    const goals = [
      g("same"),
      g("custom", { period: { ...jan, kind: "custom" } }),
      g("feb", { period: { kind: "month", start: "2027-02-01", end: "2027-02-28" } }),
      g("closed", { result: { status: "met" } as Goal["result"] }),
      g("here", { circleIds: ["c1"] }),
      g("elsewhere", { circleIds: ["c2"] }),
    ];
    // "custom" is the same days picked as own dates: it matches.
    expect(goalsForCircle(goals, jan, "c1").map((x) => x.id)).toEqual([
      "same",
      "custom",
      "elsewhere",
    ]);
    expect(goalsForCircle(goals, jan).map((x) => x.id)).toEqual([
      "same",
      "custom",
      "here",
      "elsewhere",
    ]);
    expect(goalsForCircle(goals, null)).toEqual([]);
  });

  it("says why a goal in circles can't be deleted", () => {
    expect(linkedNote(["flatmates"])).toBe(
      "It's in flatmates, so its days are the circle's. To delete it, leave it first; it carries on as your own.",
    );
    expect(linkedNote(["a", "b", "c"])).toContain("in a, b and c");
    expect(linkedNote(["a", "b"])).toContain("leave them first");
    expect(linkedNote([])).toContain("in a circle");
  });
});
