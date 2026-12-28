import { describe, expect, it } from "vite-plus/test";
import { goalClosesAt } from "./goalClosePlan";
import { goalEndedId, goalWhat } from "./goalPlan";

describe("goalClosesAt", () => {
  it("leaves the whole day after the last day for late entries, in the owner's zone", () => {
    expect(new Date(goalClosesAt("2026-12-31", "Asia/Tokyo")).toISOString()).toBe(
      "2027-01-01T15:00:00.000Z",
    );
    // Across a month's end, and a daylight-saving zone's.
    expect(new Date(goalClosesAt("2027-01-31", "America/Toronto")).toISOString()).toBe(
      "2027-02-02T05:00:00.000Z",
    );
    expect(new Date(goalClosesAt("2027-03-13", "America/Toronto")).toISOString()).toBe(
      "2027-03-15T04:00:00.000Z",
    );
  });

  it("falls back to UTC without a zone it knows", () => {
    expect(new Date(goalClosesAt("2026-12-31")).toISOString()).toBe("2027-01-02T00:00:00.000Z");
    expect(new Date(goalClosesAt("2026-12-31", "Mars/Olympus")).toISOString()).toBe(
      "2027-01-02T00:00:00.000Z",
    );
  });
});

describe("goal_ended copy helpers", () => {
  const categories = [
    { id: "food", name: "Eating out" },
    { id: "coffee", name: "Coffee" },
  ];

  it("say what a goal counted", () => {
    expect(goalWhat({ kind: "total" }, categories)).toBe("all spending");
    expect(goalWhat({ kind: "total", everydayOnly: true }, categories)).toBe("everyday spending");
    expect(goalWhat({ kind: "categories", categoryIds: ["food", "coffee"] }, categories)).toBe(
      "Eating out + Coffee",
    );
    // A category that's gone since keeps its id.
    expect(goalWhat({ kind: "categories", categoryIds: ["gone"] }, categories)).toBe("gone");
    expect(goalWhat({ kind: "keyword", query: " blue bottle " }, categories)).toBe("“blue bottle”");
  });

  it("give each goal one notification id", () => {
    expect(goalEndedId("abc")).toBe("goal_ended_abc");
  });
});
