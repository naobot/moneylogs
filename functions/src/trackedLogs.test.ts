import { describe, expect, it } from "vite-plus/test";
import { tracksLog, untrackedLogIds } from "./trackedLogs";

describe("tracked logs", () => {
  it("tracks every log until the person turns one off", () => {
    expect(tracksLog(undefined, "l1")).toBe(true);
    expect(tracksLog({}, "l1")).toBe(true);
    expect(tracksLog({ untrackedLogs: { l2: {} } }, "l1")).toBe(true);
    expect(tracksLog({ untrackedLogs: { l1: {} } }, "l1")).toBe(false);
  });

  it("reads the untracked ids defensively", () => {
    expect([...untrackedLogIds({ untrackedLogs: { a: 1, b: 2 } })]).toEqual(["a", "b"]);
    expect(untrackedLogIds({ untrackedLogs: "nonsense" }).size).toBe(0);
    expect(untrackedLogIds(null).size).toBe(0);
  });
});
