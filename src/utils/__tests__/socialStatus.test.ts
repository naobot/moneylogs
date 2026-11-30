import { describe, it, expect } from "vite-plus/test";
import dayjs from "@/utils/configuredDayjs";
import { socialLogPhase, socialLogStatus } from "../socialStatus";

const formatDay = (d: dayjs.Dayjs) => d.format("ddd D MMM");
const tz = "Asia/Tokyo";
const at = (s: string) => dayjs.tz(s, tz);

describe("socialLogPhase", () => {
  it("ended wins, then closing, then upcoming", () => {
    expect(socialLogPhase({ isFuture: false, isPostingClosed: true, isReadOnly: true })).toBe(
      "ended",
    );
    expect(socialLogPhase({ isFuture: false, isPostingClosed: true, isReadOnly: false })).toBe(
      "closing",
    );
    expect(socialLogPhase({ isFuture: true, isPostingClosed: false, isReadOnly: false })).toBe(
      "upcoming",
    );
    expect(socialLogPhase({ isFuture: false, isPostingClosed: false, isReadOnly: false })).toBe(
      "running",
    );
  });
});

describe("socialLogStatus", () => {
  const base = {
    start: at("2026-11-23T09:00"),
    end: at("2026-11-29T22:00"),
    readyIn: "in 5 hours",
    formatDay,
  };

  it("counts calendar days while it runs", () => {
    expect(socialLogStatus({ ...base, phase: "running", now: at("2026-11-25T08:00") })).toBe(
      "day 3 of 7 · ends sun 29 nov",
    );
    expect(socialLogStatus({ ...base, phase: "running", now: at("2026-11-23T09:30") })).toBe(
      "day 1 of 7 · ends sun 29 nov",
    );
  });

  it("gives a midnight end to the day before", () => {
    const end = at("2026-11-30T00:00");
    expect(socialLogStatus({ ...base, end, phase: "running", now: at("2026-11-29T23:00") })).toBe(
      "day 7 of 7 · ends sun 29 nov",
    );
    expect(socialLogStatus({ ...base, end, phase: "ended", now: at("2026-12-01T09:00") })).toBe(
      "ended sun 29 nov",
    );
  });

  it("says when it starts, and when the summary opens after your window closes", () => {
    expect(socialLogStatus({ ...base, phase: "upcoming", now: at("2026-11-20T09:00") })).toBe(
      "starts mon 23 nov",
    );
    expect(socialLogStatus({ ...base, phase: "closing", now: at("2026-11-29T23:00") })).toBe(
      "your posting window has closed · summary ready in 5 hours",
    );
  });
});
