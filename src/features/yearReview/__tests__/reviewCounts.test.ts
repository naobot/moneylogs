import { beforeEach, describe, expect, it } from "vite-plus/test";

import {
  countedLogs,
  forgetShortCount,
  MAX_COUNTED_LOGS,
  sessionCounts,
  shortCountKey,
} from "../reviewCounts";

describe("review counts", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionCounts.clear();
  });

  it("counts the personal log first, and no more than the cap", () => {
    const ids = Array.from({ length: 15 }, (_, i) => `l${i}`);
    const logs = countedLogs(ids, "l12");
    expect(logs).toHaveLength(MAX_COUNTED_LOGS);
    expect(logs[0]).toBe("l12");
    expect(logs.slice(1, 3)).toEqual(["l0", "l1"]);
    expect(countedLogs(["a", "b"], null)).toEqual(["a", "b"]);
  });

  it("forgets a short count for the entry's year, on the device and in the session", () => {
    localStorage.setItem(shortCountKey("me", 2026), "2026-12-26");
    localStorage.setItem(shortCountKey("me", 2025), "2026-12-26");
    localStorage.setItem(shortCountKey("you", 2026), "2026-12-26");
    sessionCounts.set("me|2026|l0", Promise.resolve(false));
    sessionCounts.set("me|2025|l0", Promise.resolve(false));
    forgetShortCount("me", "2026-12-26");
    expect(localStorage.getItem(shortCountKey("me", 2026))).toBeNull();
    expect(localStorage.getItem(shortCountKey("me", 2025))).not.toBeNull();
    expect(localStorage.getItem(shortCountKey("you", 2026))).not.toBeNull();
    expect([...sessionCounts.keys()]).toEqual(["me|2025|l0"]);
  });
});
