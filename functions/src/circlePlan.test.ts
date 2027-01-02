import { describe, expect, it } from "vite-plus/test";
import {
  admitCirclePhoto,
  someoneLeft,
  MAX_CIRCLE_PHOTO_BYTES,
  MAX_CIRCLE_PHOTO_TOTAL_BYTES,
  MAX_CIRCLE_PHOTOS_PER_DAY,
  checkInDue,
  circleGoal,
  circleMemberState,
  circlePace,
  circleShare,
  cleanText,
  goalCircleIds,
  goalInputChanged,
  isoWeekday,
  linkError,
  joinError,
  monthBearsOn,
  MAX_CIRCLE_INVITES_PER_CALL,
  openCircleCount,
  parseCircleInvite,
  parseCreateCircle,
  parseJoinCircle,
  parseRenameCircle,
  validateCircle,
  validateCircleGoal,
} from "./circlePlan";

const january = { kind: "month" as const, start: "2027-01-01", end: "2027-01-31" };
const goal = {
  ledgerId: "personal",
  scope: { kind: "categories" as const, categoryIds: ["eat"] },
  currency: "JPY",
  target: { kind: "amount" as const, amount: 30000 },
};
const create = {
  title: "  january,   gently ",
  period: january,
  rhythm: "weekly",
  weekday: 7,
  goal,
  label: "less eating out",
  friendIds: ["mika", "sam", "mika"],
};

describe("parseCreateCircle", () => {
  it("cleans the name and drops repeated friends", () => {
    expect(parseCreateCircle(create)).toEqual({
      circle: { title: "january, gently", period: january, rhythm: "weekly", weekday: 7 },
      goal: { kind: "new", goal },
      label: "less eating out",
      friendIds: ["mika", "sam"],
    });
  });

  it("takes a daily circle without a weekday, and no friends yet", () => {
    const { weekday: _, friendIds: __, ...daily } = { ...create, rhythm: "daily" };
    expect(parseCreateCircle(daily)?.circle).toEqual({
      title: "january, gently",
      period: january,
      rhythm: "daily",
    });
    expect(parseCreateCircle(daily)?.friendIds).toEqual([]);
  });

  it("takes one of your goals by id instead of a new one", () => {
    const { goal: _, ...rest } = create;
    expect(parseCreateCircle({ ...rest, goalId: "g1" })?.goal).toEqual({
      kind: "existing",
      goalId: "g1",
    });
    expect(parseCreateCircle({ ...create, goalId: "g1" })).toBeNull();
    expect(parseCreateCircle({ ...rest, goalId: "a/b" })).toBeNull();
    expect(parseCreateCircle(rest)).toBeNull();
  });

  it("refuses what's malformed", () => {
    expect(parseCreateCircle(null)).toBeNull();
    expect(parseCreateCircle({ ...create, title: "   " })).toBeNull();
    expect(parseCreateCircle({ ...create, title: "x".repeat(41) })).toBeNull();
    expect(parseCreateCircle({ ...create, label: "" })).toBeNull();
    expect(parseCreateCircle({ ...create, weekday: 0 })).toBeNull();
    expect(parseCreateCircle({ ...create, rhythm: "daily", weekday: 3 })).toBeNull();
    expect(parseCreateCircle({ ...create, rhythm: "hourly" })).toBeNull();
    expect(parseCreateCircle({ ...create, period: { ...january, kind: "week" } })).toBeNull();
    expect(parseCreateCircle({ ...create, goal: { ...goal, ledgerId: "a/b" } })).toBeNull();
    expect(
      parseCreateCircle({
        ...create,
        friendIds: Array.from({ length: MAX_CIRCLE_INVITES_PER_CALL + 1 }, (_, i) => `f${i}`),
      }),
    ).toBeNull();
  });
});

describe("the other requests", () => {
  it("join needs a circle, a goal and a label", () => {
    expect(parseJoinCircle({ circleId: "c1", goal, label: " treats " })).toEqual({
      circleId: "c1",
      goal: { kind: "new", goal },
      label: "treats",
    });
    expect(parseJoinCircle({ circleId: "c1", goalId: "g1", label: "treats" })?.goal).toEqual({
      kind: "existing",
      goalId: "g1",
    });
    expect(parseJoinCircle({ circleId: "c1", goal })).toBeNull();
    expect(parseJoinCircle({ circleId: "../x", goal, label: "x" })).toBeNull();
  });

  it("invite needs at least one friend", () => {
    expect(parseCircleInvite({ circleId: "c1", friendIds: ["kai"] })).toEqual({
      circleId: "c1",
      friendIds: ["kai"],
    });
    expect(parseCircleInvite({ circleId: "c1", friendIds: [] })).toBeNull();
  });

  it("rename cleans the name", () => {
    expect(parseRenameCircle({ circleId: "c1", title: " feb " })).toEqual({
      circleId: "c1",
      title: "feb",
    });
    expect(parseRenameCircle({ circleId: "c1", title: "" })).toBeNull();
  });

  it("cleanText collapses spaces and caps the length", () => {
    expect(cleanText(" a \n b ", 10)).toBe("a b");
    expect(cleanText("abc", 2)).toBeNull();
    expect(cleanText(3, 10)).toBeNull();
  });
});

describe("validateCircle", () => {
  const circle = { title: "january", period: january, rhythm: "weekly" as const, weekday: 7 };

  it("accepts a new circle with a period a goal could have", () => {
    expect(validateCircle(circle, "2026-12-28")).toBeNull();
  });

  it("follows a new goal's rules for its days", () => {
    expect(validateCircle(circle, "2027-02-03")).toBe("start");
    expect(
      validateCircle(
        { ...circle, period: { kind: "month", start: "2026-11-01", end: "2026-11-30" } },
        "2026-11-15",
      ),
    ).toBeNull();
    expect(
      validateCircle(
        { ...circle, period: { kind: "month", start: "2026-12-01", end: "2027-01-31" } },
        "2026-12-28",
      ),
    ).toBe("period");
  });

  it("needs a weekday for a weekly circle", () => {
    expect(validateCircle({ ...circle, weekday: undefined }, "2026-12-28")).toBe("rhythm");
    expect(validateCircle({ ...circle, title: " " }, "2026-12-28")).toBe("title");
  });
});

describe("goals in circles", () => {
  it("take the circle's days", () => {
    expect(circleGoal(goal, january)).toEqual({ ...goal, period: january });
  });

  it("are checked as goals", () => {
    expect(validateCircleGoal(goal, january, "2026-12-28", { joining: false })).toBeNull();
    expect(
      validateCircleGoal({ ...goal, currency: "yen" }, january, "2026-12-28", { joining: false }),
    ).toBe("currency");
    const custom = { kind: "custom" as const, start: "2027-01-04", end: "2027-02-14" };
    expect(
      validateCircleGoal(
        { ...goal, target: { kind: "relative", percent: 80, baseline: "previous" } },
        custom,
        "2026-12-28",
        { joining: false },
      ),
    ).toBe("relative");
  });

  it("can join a circle that started in an earlier month, from its first day", () => {
    const quarter = { kind: "quarter" as const, start: "2027-01-01", end: "2027-03-31" };
    expect(validateCircleGoal(goal, quarter, "2027-02-10", { joining: true })).toBeNull();
    expect(joinError(quarter, "2027-02-10")).toBeNull();
  });
});

describe("joinError", () => {
  it("is open until the last day", () => {
    expect(joinError(january, "2026-12-28")).toBeNull();
    expect(joinError(january, "2027-01-31")).toBeNull();
    expect(joinError(january, "2027-02-01")).toBe("ended");
  });

  it("closes a circle that began partway into an earlier month", () => {
    const custom = { kind: "custom" as const, start: "2027-01-15", end: "2027-02-14" };
    expect(joinError(custom, "2027-01-20")).toBeNull();
    expect(joinError(custom, "2027-02-01")).toBe("ended");
  });
});

describe("openCircleCount", () => {
  it("leaves out circles that are over", () => {
    expect(
      openCircleCount(
        [{ end: "2026-12-31" }, { end: "2026-12-27" }, { end: "2027-01-31" }],
        "2026-12-28",
      ),
    ).toBe(2);
  });
});

describe("what others see", () => {
  it("is a whole percentage, never below zero", () => {
    expect(circleShare(8700, 30000)).toBe(29);
    expect(circleShare(31200, 30000)).toBe(104);
    expect(circleShare(-500, 30000)).toBe(0);
    expect(circleShare(100, null)).toBeNull();
    expect(circleShare(100, 0)).toBeNull();
  });

  it("works out the state from the share and the days", () => {
    // sun 10 jan: 10 of 31 days, a pace of 32%.
    expect(circlePace(january, "2027-01-10")).toBe(32);
    expect(circleMemberState(29, january, "2027-01-10")).toBe("onTrack");
    expect(circleMemberState(47, january, "2027-01-10")).toBe("ahead");
    expect(circleMemberState(104, january, "2027-01-10")).toBe("over");
    expect(circleMemberState(100, january, "2027-01-31")).toBe("onTrack");
    expect(circleMemberState(40, january, "2026-12-30")).toBe("onTrack");
    expect(circleMemberState(null, january, "2027-01-10")).toBe("onTrack");
  });
});

describe("check-ins", () => {
  it("counts weekdays from Monday", () => {
    expect(isoWeekday("2027-01-04")).toBe(1);
    expect(isoWeekday("2027-01-10")).toBe(7);
  });

  it("are due daily, or on the circle's weekday, while it runs", () => {
    const weekly = { rhythm: "weekly" as const, weekday: 7, period: january };
    expect(checkInDue(weekly, "2027-01-10")).toBe(true);
    expect(checkInDue(weekly, "2027-01-11")).toBe(false);
    expect(checkInDue({ rhythm: "daily", period: january }, "2027-01-11")).toBe(true);
    expect(checkInDue({ rhythm: "daily", period: january }, "2026-12-31")).toBe(false);
    expect(checkInDue({ rhythm: "daily", period: january }, "2027-02-01")).toBe(false);
  });
});

describe("keeping shares current", () => {
  it("follows the months a goal counts, and the ones it compares with", () => {
    const amount = { period: january, target: { kind: "amount" as const, amount: 1 } };
    expect(monthBearsOn(amount, "2027-01")).toBe(true);
    expect(monthBearsOn(amount, "2026-12")).toBe(false);
    const relative = {
      period: january,
      target: { kind: "relative" as const, percent: 80, baseline: "previous" as const },
    };
    expect(monthBearsOn(relative, "2026-12")).toBe(true);
    expect(monthBearsOn(relative, "2026-11")).toBe(false);
  });

  it("works a share out again when the goal itself changes", () => {
    const g = { ...goal, period: january, circleId: "c1" };
    expect(goalInputChanged(undefined, g)).toBe(true);
    expect(goalInputChanged(g, { ...g })).toBe(false);
    expect(goalInputChanged(g, { ...g, target: { kind: "amount", amount: 25000 } })).toBe(true);
    // Into another circle: worked out for it. Out of one, or circleId moved to circleIds: not.
    expect(goalInputChanged(g, { ...g, circleIds: ["c1", "c2"] })).toBe(true);
    expect(goalInputChanged(g, { ...g, circleId: undefined, circleIds: ["c1"] })).toBe(false);
    expect(goalInputChanged(g, { ...g, circleId: undefined })).toBe(false);
    // Map key order isn't kept by Firestore; the content is what counts.
    expect(
      goalInputChanged(g, { ...g, target: { amount: 30000, kind: "amount" } as typeof g.target }),
    ).toBe(false);
  });

  it("but not for what the server stamps on it", () => {
    const g = { ...goal, period: january, circleId: "c1" };
    expect(goalInputChanged(g, { ...g, closesAt: 1, updatedAt: 2 } as typeof g)).toBe(false);
  });
});

describe("goals in circles", () => {
  it("reads the circles a goal is in, old single circleId included", () => {
    expect(goalCircleIds({ circleIds: ["c1", "c2"] })).toEqual(["c1", "c2"]);
    expect(goalCircleIds({ circleId: "c1" })).toEqual(["c1"]);
    // Both (a legacy goal brought into another circle): neither is lost.
    expect(goalCircleIds({ circleIds: ["c2"], circleId: "c1" })).toEqual(["c1", "c2"]);
    expect(goalCircleIds({ circleIds: ["c1"], circleId: "c1" })).toEqual(["c1"]);
    expect(goalCircleIds({})).toEqual([]);
  });

  it("links a goal only with the circle's exact days, open, and not twice", () => {
    const g = { period: january };
    expect(linkError(g, "c1", january)).toBeNull();
    expect(linkError({ ...g, circleIds: ["c2"] }, "c1", january)).toBeNull();
    expect(linkError({ ...g, circleIds: ["c1"] }, "c1", january)).toBe("goalLinked");
    expect(linkError({ ...g, circleId: "c1" }, "c1", january)).toBe("goalLinked");
    expect(linkError({ ...g, circleId: "c1", circleIds: ["c2"] }, "c1", january)).toBe(
      "goalLinked",
    );
    expect(linkError(g, "c1", { ...january, end: "2027-01-30" })).toBe("goalDays");
    // The same days picked another way still match.
    expect(linkError(g, "c1", { ...january, kind: "custom" })).toBeNull();
    expect(
      linkError({ period: { kind: "rest", start: "2027-01-10", end: "2027-01-31" } }, "c1", {
        kind: "custom",
        start: "2027-01-10",
        end: "2027-01-31",
      }),
    ).toBeNull();
    expect(linkError({ ...g, result: { status: "met" } }, "c1", january)).toBe("goalGone");
    expect(linkError(null, "c1", january)).toBe("goalGone");
    // A new circle has no id yet.
    expect(linkError({ ...g, circleIds: ["c1"] }, null, january)).toBeNull();
  });
});

describe("admitCirclePhoto", () => {
  const MB = 1024 * 1024;
  it("counts each person's photos per day, starting again the next", () => {
    expect(admitCirclePhoto(undefined, undefined, MB, "2027-01-02")).toEqual({
      ok: true,
      mine: { day: "2027-01-02", count: 1 },
      bytes: MB,
    });
    const full = { day: "2027-01-02", count: MAX_CIRCLE_PHOTOS_PER_DAY };
    expect(admitCirclePhoto(full, { bytes: MB }, MB, "2027-01-02")).toEqual({
      ok: false,
      mine: full,
      bytes: MB,
    });
    expect(admitCirclePhoto(full, { bytes: MB }, MB, "2027-01-03").ok).toBe(true);
  });

  it("holds the circle to its total, and each photo to its size", () => {
    const nearly = { bytes: MAX_CIRCLE_PHOTO_TOTAL_BYTES - MB };
    expect(admitCirclePhoto(undefined, nearly, MB, "2027-01-02").ok).toBe(true);
    expect(admitCirclePhoto(undefined, nearly, MB + 1, "2027-01-02").ok).toBe(false);
    expect(
      admitCirclePhoto(undefined, undefined, MAX_CIRCLE_PHOTO_BYTES + 1, "2027-01-02").ok,
    ).toBe(false);
  });
});

describe("someoneLeft", () => {
  it("is anyone in the circle before who isn't after", () => {
    expect(someoneLeft(["a", "b"], ["a"])).toBe(true);
    expect(someoneLeft(["a", "b"], ["b", "a"])).toBe(false);
    expect(someoneLeft(["a"], ["a", "c"])).toBe(false);
    // Joined and left at once still leaves someone out.
    expect(someoneLeft(["a", "b"], ["a", "c"])).toBe(true);
    expect(someoneLeft(undefined, ["a"])).toBe(false);
    expect(someoneLeft(["a"], undefined)).toBe(true);
  });
});
