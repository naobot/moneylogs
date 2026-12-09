import { describe, expect, it } from "vite-plus/test";
import {
  batches,
  localHour,
  needsNotice,
  NOTICE_FIELD,
  NOTICE_USER_FIELDS,
} from "./yearReviewNoticePlan";

// 24 Dec 2026, 18:00 UTC: 10:00 in Vancouver, 03:00 on the 25th in Tokyo.
const now = Date.UTC(2026, 11, 24, 18);
const base = { year: 2026, now, uid: "u1", marked: undefined };

describe("needsNotice", () => {
  it("is due from 10:00 local on the 24th", () => {
    expect(needsNotice({ ...base, timezone: "America/Vancouver" })).toBe(true);
    expect(needsNotice({ ...base, timezone: "Asia/Tokyo" })).toBe(true);
    // 08:00 in Honolulu.
    expect(needsNotice({ ...base, timezone: "Pacific/Honolulu" })).toBe(false);
  });

  it("skips anyone already sent or below the minimum, and docs without a uid", () => {
    expect(needsNotice({ ...base, timezone: "Asia/Tokyo", marked: "sent" })).toBe(false);
    expect(needsNotice({ ...base, timezone: "Asia/Tokyo", marked: "below" })).toBe(false);
    expect(needsNotice({ ...base, timezone: "Asia/Tokyo", uid: undefined })).toBe(false);
  });

  it("treats a missing or unknown zone as UTC", () => {
    expect(localHour(now, "Not/AZone")).toBe(18);
    expect(needsNotice({ ...base, timezone: undefined })).toBe(true);
    expect(needsNotice({ ...base, timezone: "Not/AZone" })).toBe(true);
  });
});

describe("batches", () => {
  it("splits into runs of a size", () => {
    expect(batches([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(batches([], 2)).toEqual([]);
  });
});

describe("NOTICE_USER_FIELDS", () => {
  // The run reads user docs through a projection: a field left out reads as missing.
  it("includes what decides tracking, so the count skips untracked logs", () => {
    expect(NOTICE_USER_FIELDS).toContain("logTracking");
    expect(NOTICE_USER_FIELDS).toContain("archivedLogs");
    expect(NOTICE_USER_FIELDS).toContain(NOTICE_FIELD);
  });
});
