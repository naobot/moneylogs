import { describe, it, expect } from "vite-plus/test";
import {
  friendsToInvite,
  isStepValid,
  participantsError,
  reachableStepIndex,
  runLength,
  scheduleError,
  stepsFor,
  stepsForState,
  titleError,
  WizardState,
  sublogLineName,
  sublogNameError,
  presetFromParams,
  splitsCosts,
  withMode,
} from "@/features/createLog/wizardSteps";

const base: WizardState = {
  mode: null,
  title: "",
  maxParticipants: 10,
  startDate: "2026-11-01",
  startTime: "00:00",
  endDate: "2026-11-30",
  endTime: "23:59",
  defaultCurrency: "JPY",
  inviteFriendIds: [],
  parentId: null,
  sublogName: "",
};

describe("stepsFor", () => {
  it("only offers the type step before a mode is chosen", () => {
    expect(stepsFor(null)).toEqual(["type"]);
  });

  it("asks for dates in social mode and a currency in financial mode", () => {
    expect(stepsFor("social")).toEqual(["type", "basics", "schedule", "review"]);
    expect(stepsFor("financial")).toEqual(["type", "basics", "parent", "currency", "review"]);
  });

  it("puts the optional friends step just before review", () => {
    expect(stepsFor("social", true)).toEqual(["type", "basics", "schedule", "friends", "review"]);
    expect(stepsFor("financial", true)).toEqual([
      "type",
      "basics",
      "parent",
      "currency",
      "friends",
      "review",
    ]);
  });

  it("offers the friends step only when the log has room for more than you", () => {
    expect(stepsForState({ ...base, mode: "social" })).toContain("friends");
    expect(stepsForState({ ...base, mode: "social", maxParticipants: 1 })).not.toContain("friends");
  });
});

describe("friendsToInvite", () => {
  const picked = { ...base, mode: "social" as const, inviteFriendIds: ["a", "b", "c"] };

  it("invites everyone picked when there's room", () => {
    expect(friendsToInvite(picked)).toEqual(["a", "b", "c"]);
  });

  it("drops picks past the spots left after lowering the cap", () => {
    expect(friendsToInvite({ ...picked, maxParticipants: 3 })).toEqual(["a", "b"]);
  });

  it("invites nobody to a log for just you", () => {
    expect(friendsToInvite({ ...picked, maxParticipants: 1 })).toEqual([]);
  });

  it("never blocks the wizard: the step is optional", () => {
    expect(isStepValid("friends", picked)).toBe(true);
    expect(isStepValid("friends", { ...picked, inviteFriendIds: [] })).toBe(true);
  });
});

describe("field errors", () => {
  it("limits title length", () => {
    expect(titleError("x".repeat(20))).toBeUndefined();
    expect(titleError("x".repeat(21))).toMatch(/20 characters/);
  });

  it("bounds participants to whole numbers from 1 to 30", () => {
    expect(participantsError(1)).toBeUndefined();
    expect(participantsError(30)).toBeUndefined();
    expect(participantsError(0)).toBeDefined();
    expect(participantsError(31)).toBeDefined();
    expect(participantsError(2.5)).toBeDefined();
  });

  it("keeps the original social date rules", () => {
    expect(scheduleError("2026-11-01", "2026-12-01")).toBeUndefined();
    expect(scheduleError("2026-11-02", "2026-11-01")).toMatch(/before/);
    expect(scheduleError("2026-11-01", "2026-12-03")).toMatch(/within a month/);
  });
});

describe("isStepValid", () => {
  it("requires a non-blank title on the basics step", () => {
    expect(isStepValid("basics", { ...base, title: "   " })).toBe(false);
    expect(isStepValid("basics", { ...base, title: "Trip" })).toBe(true);
  });

  it("validates review against every earlier step for the chosen mode", () => {
    const financial = { ...base, mode: "financial" as const, title: "Home" };
    expect(isStepValid("review", financial)).toBe(true);
    // Bad social dates don't matter for a financial log...
    expect(isStepValid("review", { ...financial, endDate: "2020-01-01" })).toBe(true);
    // ...but they do for a social one.
    expect(isStepValid("review", { ...financial, mode: "social", endDate: "2020-01-01" })).toBe(
      false,
    );
  });
});

describe("reachableStepIndex", () => {
  it("clamps a deep link to the first incomplete step", () => {
    expect(reachableStepIndex(3, base)).toBe(0);
    expect(reachableStepIndex(3, { ...base, mode: "financial" })).toBe(1);
    expect(reachableStepIndex(3, { ...base, mode: "financial", title: "Home" })).toBe(3);
  });

  it("clamps out-of-range and junk values", () => {
    const ready = { ...base, mode: "social" as const, title: "Trip" };
    // type, basics, schedule, friends, review
    expect(reachableStepIndex(99, ready)).toBe(4);
    expect(reachableStepIndex(-4, ready)).toBe(0);
    expect(reachableStepIndex(NaN, ready)).toBe(0);
  });
});

describe("the parent step", () => {
  it("is optional, and checks the line's name only when there's a parent", () => {
    expect(isStepValid("parent", { ...base, mode: "financial" })).toBe(true);
    const long = "x".repeat(21);
    expect(isStepValid("parent", { ...base, sublogName: long })).toBe(true);
    expect(isStepValid("parent", { ...base, parentId: "p", sublogName: long })).toBe(false);
    expect(sublogNameError(long)).toBeDefined();
  });

  it("names the line after the log unless given a name", () => {
    expect(sublogLineName({ title: " Bali 2026 ", sublogName: "" })).toBe("Bali 2026");
    expect(sublogLineName({ title: "Bali 2026", sublogName: "trip" })).toBe("trip");
  });
});

describe("presetFromParams", () => {
  it("starts a financial sublog of the given parent", () => {
    expect(presetFromParams(new URLSearchParams("parent=abc&step=1"))).toEqual({
      mode: "financial",
      parentId: "abc",
      maxParticipants: 1,
    });
  });

  it("presets nothing without a parent", () => {
    expect(presetFromParams(new URLSearchParams("step=1"))).toEqual({});
  });

  it("lets a preset sublog skip straight past the type step", () => {
    const s = { ...base, ...presetFromParams(new URLSearchParams("parent=abc")) };
    expect(reachableStepIndex(1, s)).toBe(1);
  });
});

describe("runLength", () => {
  const run = (startDate: string, startTime: string, endDate: string, endTime: string) =>
    runLength({ startDate, startTime, endDate, endTime });

  it("says days to the nearest half", () => {
    expect(run("2026-12-04", "09:00", "2026-12-10", "21:00")).toBe("runs 6½ days");
    expect(run("2026-12-04", "00:00", "2026-12-05", "00:00")).toBe("runs 1 day");
    expect(run("2026-12-04", "09:00", "2026-12-11", "09:00")).toBe("runs 7 days");
  });

  it("says hours under a day", () => {
    expect(run("2026-12-04", "09:00", "2026-12-04", "18:00")).toBe("runs 9 hours");
  });

  it("is null until both ends are set and the end is after the start", () => {
    expect(run("2026-12-04", "09:00", "", "21:00")).toBeNull();
    expect(run("2026-12-10", "09:00", "2026-12-04", "21:00")).toBeNull();
  });
});

describe("withMode", () => {
  it("starts a financial log at 1 member and a social log at 10", () => {
    expect(withMode({ mode: null, maxParticipants: 10 }, "financial").maxParticipants).toBe(1);
    expect(withMode({ mode: null, maxParticipants: 10 }, "social").maxParticipants).toBe(10);
  });

  it("follows the new type's default when switching, if the number wasn't changed", () => {
    expect(withMode({ mode: "financial", maxParticipants: 1 }, "social").maxParticipants).toBe(10);
    expect(withMode({ mode: "social", maxParticipants: 10 }, "financial").maxParticipants).toBe(1);
  });

  it("keeps a number the person chose", () => {
    expect(withMode({ mode: "financial", maxParticipants: 3 }, "social").maxParticipants).toBe(3);
    expect(withMode({ mode: "social", maxParticipants: 4 }, "financial").maxParticipants).toBe(4);
  });
});

describe("splitsCosts", () => {
  it("only splits a financial log with room for others, when asked", () => {
    const shared = { ...base, mode: "financial" as const, maxParticipants: 3, splitCosts: true };
    expect(splitsCosts(shared)).toBe(true);
    expect(splitsCosts({ ...shared, maxParticipants: 1 })).toBe(false);
    expect(splitsCosts({ ...shared, mode: "social" })).toBe(false);
    expect(splitsCosts({ ...shared, splitCosts: undefined })).toBe(false);
  });
});
