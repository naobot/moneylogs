import { describe, it, expect } from "vite-plus/test";
import {
  dayChoices,
  describeRepeat,
  formatDueDay,
  MAX_SCHEDULE_LABEL_LENGTH,
  ordinal,
  repeatOnDate,
  repeatPhrase,
  repeatSetup,
  resumeSkips,
  schedulerToday,
  scheduleFormError,
  scheduleLabelOf,
  schedulesByCategory,
  switchRepeat,
  withMonth,
} from "@/utils/schedules";
import { LedgerSchedule } from "@/types/ledger";

describe("schedules", () => {
  it("writes ordinals", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 31].map(ordinal)).toEqual([
      "1st",
      "2nd",
      "3rd",
      "4th",
      "11th",
      "12th",
      "13th",
      "21st",
      "22nd",
      "23rd",
      "31st",
    ]);
  });

  it("describes repeats and due days in lowercase", () => {
    expect(describeRepeat({ every: "month", day: 5 })).toBe("monthly · 5th");
    expect(describeRepeat({ every: "year", month: 3, day: 12 })).toBe("yearly · 12 mar");
    expect(formatDueDay("2026-12-05", "2026")).toBe("5 dec");
    expect(formatDueDay("2027-01-05", "2026")).toBe("5 jan 2027");
  });

  it("offers the days a repeat can fall on", () => {
    expect(dayChoices({ every: "month", day: 1 })).toHaveLength(31);
    expect(dayChoices({ every: "year", month: 2, day: 1 })).toHaveLength(29);
    expect(dayChoices({ every: "year", month: 4, day: 1 })).toHaveLength(30);
  });

  it("clamps the day when switching to yearly or another month", () => {
    expect(switchRepeat({ every: "month", day: 31 }, "year")).toEqual({
      every: "year",
      month: 1,
      day: 31,
    });
    expect(withMonth({ every: "year", month: 1, day: 31 }, 2)).toEqual({
      every: "year",
      month: 2,
      day: 29,
    });
    expect(switchRepeat({ every: "year", month: 2, day: 29 }, "month")).toEqual({
      every: "month",
      day: 29,
    });
  });

  it("checks the form", () => {
    const values = {
      label: "rent",
      amount: "1,200",
      currency: "CAD" as const,
      repeat: { every: "month" as const, day: 1 },
    };
    expect(scheduleFormError("housing", values)).toBeUndefined();
    expect(scheduleFormError("housing", { ...values, amount: "abc" })).toBe("enter an amount");
  });

  it("groups by category, by name", () => {
    const s = (id: string, categoryId: string, label: string) =>
      ({ id, categoryId, label }) as LedgerSchedule;
    const grouped = schedulesByCategory([
      s("1", "a", "rent"),
      s("2", "b", "gym"),
      s("3", "a", "insurance"),
    ]);
    expect(grouped.get("a")!.map((x) => x.label)).toEqual(["insurance", "rent"]);
    expect(grouped.get("b")!.map((x) => x.label)).toEqual(["gym"]);
  });
});

describe("repeatOnDate", () => {
  it("falls on the entry's day monthly and its date yearly", () => {
    expect(repeatOnDate("month", "2026-12-06")).toEqual({ every: "month", day: 6 });
    expect(repeatOnDate("year", "2026-02-29")).toEqual({ every: "year", month: 2, day: 29 });
  });
});

describe("scheduleLabelOf", () => {
  it("uses the note, else the category's name, cut to fit", () => {
    expect(scheduleLabelOf(" netflix ", "subscriptions")).toBe("netflix");
    expect(scheduleLabelOf("", "rent")).toBe("rent");
    expect(scheduleLabelOf(undefined, "rent")).toBe("rent");
    expect(scheduleLabelOf("x".repeat(60), "rent")).toHaveLength(MAX_SCHEDULE_LABEL_LENGTH);
  });
});

describe("repeatPhrase", () => {
  it("reads as part of a sentence", () => {
    expect(repeatPhrase({ every: "month", day: 22 })).toBe("on the 22nd of every month");
    expect(repeatPhrase({ every: "year", month: 3, day: 12 })).toBe("every year on 12 mar");
  });
});

describe("repeatSetup / resumeSkips", () => {
  const monthly = (day: number) => ({ every: "month" as const, day });

  it("books it plainly when the first one is after the entry anyway", () => {
    // Logged for 5 nov, repeating on the 5th: next is 5 jan, after today.
    expect(repeatSetup(monthly(5), "2026-12-06", "2026-11-05")).toBe("plain");
    expect(repeatSetup(monthly(8), "2026-12-06", "2026-11-08")).toBe("plain");
  });

  it("creates it paused and resumes it when a plain booking could land on the entry", () => {
    expect(repeatSetup(monthly(6), "2026-12-06", "2026-12-06")).toBe("resume");
    expect(repeatSetup(monthly(20), "2026-12-06", "2026-12-20")).toBe("resume");
  });

  it("knows when a resume skips the entry's day without after", () => {
    // Today's entry: a resume books from tomorrow, so it's skipped on any backend.
    expect(resumeSkips(monthly(6), "2026-12-06", "2026-12-06")).toBe(true);
    // An entry ahead of time on its due day: only after keeps it from logging twice.
    expect(resumeSkips(monthly(20), "2026-12-06", "2026-12-20")).toBe(false);
  });
});

describe("schedulerToday", () => {
  // 7 dec 07:00 in Tokyo, still 6 dec in UTC.
  const now = Date.parse("2026-12-06T22:00:00Z");

  it("is the saved timezone's day, or UTC's without one (as the functions do)", () => {
    expect(schedulerToday("Asia/Tokyo", now)).toBe("2026-12-07");
    expect(schedulerToday(undefined, now)).toBe("2026-12-06");
    expect(schedulerToday("Not/AZone", now)).toBe("2026-12-06");
  });
});
