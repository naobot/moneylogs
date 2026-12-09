import { describe, expect, it } from "vite-plus/test";
import { isTracked, trackedOnly, trackingSummary } from "@/utils/trackedLogs";

describe("trackedLogs", () => {
  const user = { untrackedLogs: { b: null } };

  it("tracks every log until it's turned off, and everything without a user", () => {
    expect(isTracked(null, "a")).toBe(true);
    expect(isTracked({}, "a")).toBe(true);
    expect(isTracked(user, "a")).toBe(true);
    expect(isTracked(user, "b")).toBe(false);
  });

  it("keeps only tracked logs, by id or object, in order", () => {
    expect(trackedOnly(user, ["c", "b", "a"])).toEqual(["c", "a"]);
    expect(trackedOnly(user, [{ id: "b" }, { id: "a" }])).toEqual([{ id: "a" }]);
  });

  it("sums the logs up for /me", () => {
    expect(trackingSummary(user, [])).toBe("no financial logs yet");
    expect(trackingSummary(user, ["a"])).toBe("all tracked");
    expect(trackingSummary(user, ["a", "b"])).toBe("1 of 2 tracked");
    expect(trackingSummary(user, ["b"])).toBe("none tracked");
  });
});
