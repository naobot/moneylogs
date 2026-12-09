import { describe, expect, it } from "vite-plus/test";
import { isTracked, trackedOnly, trackingSummary, trackingToStore } from "@/utils/trackedLogs";

describe("trackedLogs", () => {
  const user = { logTracking: { b: false } };

  it("tracks an active log until it's turned off, and everything without a user", () => {
    expect(isTracked(null, "a")).toBe(true);
    expect(isTracked({}, "a")).toBe(true);
    expect(isTracked(user, "a")).toBe(true);
    expect(isTracked(user, "b")).toBe(false);
  });

  it("untracks archived logs unless they're turned back on", () => {
    expect(isTracked({ archivedLogs: { a: null } }, "a")).toBe(false);
    expect(isTracked({ archivedLogs: { a: null }, logTracking: { a: true } }, "a")).toBe(true);
    // Turned off before archiving: still off once unarchived.
    expect(isTracked({ logTracking: { a: false } }, "a")).toBe(false);
  });

  it("stores only a choice that differs from the log's default", () => {
    expect(trackingToStore(false, true)).toBeNull();
    expect(trackingToStore(false, false)).toBe(false);
    expect(trackingToStore(true, false)).toBeNull();
    expect(trackingToStore(true, true)).toBe(true);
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
