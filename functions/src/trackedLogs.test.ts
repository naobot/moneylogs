import { describe, expect, it } from "vite-plus/test";
import { tracksLog, untrackedLogIds } from "./trackedLogs";

describe("tracked logs", () => {
  it("tracks an active log until the person turns it off", () => {
    expect(tracksLog(undefined, "l1")).toBe(true);
    expect(tracksLog({}, "l1")).toBe(true);
    expect(tracksLog({ logTracking: { l2: false } }, "l1")).toBe(true);
    expect(tracksLog({ logTracking: { l1: false } }, "l1")).toBe(false);
  });

  it("untracks an archived log unless the person tracks it", () => {
    expect(tracksLog({ archivedLogs: { l1: {} } }, "l1")).toBe(false);
    expect(tracksLog({ archivedLogs: { l1: {} }, logTracking: { l1: true } }, "l1")).toBe(true);
    expect(tracksLog({ archivedLogs: { l1: {} }, logTracking: { l1: false } }, "l1")).toBe(false);
  });

  it("reads the maps defensively", () => {
    expect([
      ...untrackedLogIds({ logTracking: { a: false, b: true }, archivedLogs: { c: 1 } }),
    ]).toEqual(["a", "c"]);
    expect(untrackedLogIds({ logTracking: "nonsense", archivedLogs: 3 }).size).toBe(0);
    expect(untrackedLogIds(null).size).toBe(0);
  });
});
