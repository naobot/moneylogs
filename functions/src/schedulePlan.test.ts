import { describe, expect, it } from "vite-plus/test";
import {
  CATCH_UP_CAP,
  dueDays,
  dueInstant,
  firstDue,
  isScheduledEntry,
  firstBooking,
  nextOccurrence,
  occurrenceOn,
  parseSchedule,
  RepeatCandidate,
  REPEATED_ENTRY_WINDOW_MS,
  repeatedEntryFor,
  scheduleCategoryState,
  scheduleEntryId,
  scheduleInputError,
  ScheduleRepeat,
} from "./schedulePlan";

const monthly = (day: number): ScheduleRepeat => ({ every: "month", day });
const yearly = (month: number, day: number): ScheduleRepeat => ({ every: "year", month, day });

describe("occurrenceOn", () => {
  it("clamps the 31st to the month's last day", () => {
    expect(occurrenceOn(monthly(31), 2026, 4)).toBe("2026-04-30");
    expect(occurrenceOn(monthly(31), 2026, 2)).toBe("2026-02-28");
    expect(occurrenceOn(monthly(31), 2028, 2)).toBe("2028-02-29");
    expect(occurrenceOn(monthly(31), 2026, 12)).toBe("2026-12-31");
  });

  it("puts 29 Feb on the 28th outside leap years", () => {
    expect(occurrenceOn(yearly(2, 29), 2027, 2)).toBe("2027-02-28");
    expect(occurrenceOn(yearly(2, 29), 2028, 2)).toBe("2028-02-29");
  });

  it("has no day for a yearly schedule in other months", () => {
    expect(occurrenceOn(yearly(3, 12), 2026, 4)).toBeNull();
  });
});

describe("firstDue / nextOccurrence", () => {
  it("is on or after the day", () => {
    expect(firstDue(monthly(5), "2026-11-05")).toBe("2026-11-05");
    expect(firstDue(monthly(5), "2026-11-06")).toBe("2026-12-05");
    expect(firstDue(monthly(5), "2026-12-24")).toBe("2027-01-05");
  });

  it("is strictly after the day for nextOccurrence", () => {
    expect(nextOccurrence(monthly(5), "2026-11-05")).toBe("2026-12-05");
    expect(nextOccurrence(monthly(5), "2026-11-04")).toBe("2026-11-05");
  });

  it("moves through short months without skipping one", () => {
    expect(nextOccurrence(monthly(31), "2026-01-31")).toBe("2026-02-28");
    expect(nextOccurrence(monthly(31), "2026-02-28")).toBe("2026-03-31");
  });

  it("finds a yearly day up to a year ahead", () => {
    expect(firstDue(yearly(3, 12), "2026-11-24")).toBe("2027-03-12");
    expect(nextOccurrence(yearly(3, 12), "2027-03-12")).toBe("2028-03-12");
  });
});

describe("firstBooking", () => {
  it("counts today for a new schedule due today", () => {
    expect(firstBooking(monthly(1), "2026-12-01", true)).toBe("2026-12-01");
    expect(firstBooking(yearly(12, 1), "2026-12-01", true)).toBe("2026-12-01");
  });

  it("books the next occurrence for a new schedule not due today", () => {
    expect(firstBooking(monthly(5), "2026-12-01", true)).toBe("2026-12-05");
    expect(firstBooking(monthly(1), "2026-12-02", true)).toBe("2027-01-01");
  });

  it("starts from tomorrow for a changed or unpaused schedule", () => {
    expect(firstBooking(monthly(1), "2026-12-01", false)).toBe("2027-01-01");
    expect(firstBooking(monthly(5), "2026-12-01", false)).toBe("2026-12-05");
  });

  it("starts after a day already logged by hand", () => {
    // Logged today, due today: the next one is next month's.
    expect(firstBooking(monthly(6), "2026-12-06", true, "2026-12-06")).toBe("2027-01-06");
    expect(firstBooking(yearly(12, 6), "2026-12-06", true, "2026-12-06")).toBe("2027-12-06");
    // Logged ahead of time: nothing on or before that day.
    expect(firstBooking(monthly(20), "2026-12-06", true, "2026-12-20")).toBe("2027-01-20");
    expect(firstBooking(monthly(10), "2026-12-06", true, "2026-12-20")).toBe("2027-01-10");
    // Logged in the past: from today as usual (missed days aren't caught up).
    expect(firstBooking(monthly(5), "2026-12-06", true, "2026-11-05")).toBe("2027-01-05");
    expect(firstBooking(monthly(8), "2026-12-06", true, "2026-11-08")).toBe("2026-12-08");
  });

  it("keeps to after on a resume too", () => {
    // Created paused, then resumed (how the add form sets one up): still after the entry.
    expect(firstBooking(monthly(20), "2026-12-06", false, "2026-12-20")).toBe("2027-01-20");
    expect(firstBooking(monthly(6), "2026-12-06", false, "2026-12-06")).toBe("2027-01-06");
    expect(firstBooking(monthly(8), "2026-12-06", false, "2026-11-08")).toBe("2026-12-08");
  });

  it("ignores a malformed after", () => {
    expect(firstBooking(monthly(6), "2026-12-06", true, "soon")).toBe("2026-12-06");
  });
});

describe("dueInstant", () => {
  it("is 8am in the owner's zone", () => {
    expect(new Date(dueInstant("2026-11-24", "Asia/Tokyo")).toISOString()).toBe(
      "2026-11-23T23:00:00.000Z",
    );
  });

  it("follows daylight saving", () => {
    // Toronto: EDT (UTC-4) in July, EST (UTC-5) in December.
    expect(new Date(dueInstant("2026-07-01", "America/Toronto")).toISOString()).toBe(
      "2026-07-01T12:00:00.000Z",
    );
    expect(new Date(dueInstant("2026-12-01", "America/Toronto")).toISOString()).toBe(
      "2026-12-01T13:00:00.000Z",
    );
  });

  it("falls back to UTC for a missing or unknown zone", () => {
    const utc = "2026-11-24T08:00:00.000Z";
    expect(new Date(dueInstant("2026-11-24")).toISOString()).toBe(utc);
    expect(new Date(dueInstant("2026-11-24", "Mars/Olympus")).toISOString()).toBe(utc);
  });
});

describe("dueDays", () => {
  it("logs the day it's due and books the next", () => {
    expect(dueDays(monthly(5), "2026-11-05", "2026-11-05")).toEqual({
      days: ["2026-11-05"],
      next: "2026-12-05",
    });
  });

  it("does nothing before the day", () => {
    expect(dueDays(monthly(5), "2026-12-05", "2026-11-30")).toEqual({
      days: [],
      next: "2026-12-05",
    });
  });

  it("catches up missed days, keeping only the latest few", () => {
    const { days, next } = dueDays(monthly(1), "2026-01-01", "2026-06-15");
    expect(days).toHaveLength(CATCH_UP_CAP);
    expect(days).toEqual(["2026-04-01", "2026-05-01", "2026-06-01"]);
    expect(next).toBe("2026-07-01");
  });
});

describe("scheduleEntryId / isScheduledEntry", () => {
  it("is fixed per schedule and day", () => {
    expect(scheduleEntryId("abc", "2026-11-05")).toBe("abc_2026-11-05");
  });

  it("is any write to a scheduled entry, edits and day moves included", () => {
    expect(isScheduledEntry({ scheduleId: "abc" })).toBe(true);
    expect(isScheduledEntry({})).toBe(false);
    expect(isScheduledEntry(undefined)).toBe(false);
  });
});

describe("scheduleInputError / parseSchedule", () => {
  const input = {
    categoryId: "housing",
    label: "rent",
    amount: 1200,
    currency: "CAD",
    repeat: monthly(1),
  };

  it("accepts a complete schedule", () => {
    expect(scheduleInputError(input)).toBeUndefined();
    expect(scheduleInputError({ ...input, repeat: yearly(2, 29) })).toBeUndefined();
  });

  it("says what's missing", () => {
    expect(scheduleInputError({ ...input, label: "  " })).toBe("give it a name");
    expect(scheduleInputError({ ...input, amount: 0 })).toBe("enter an amount");
    expect(scheduleInputError({ ...input, currency: "cad" })).toBe("pick a currency");
    expect(scheduleInputError({ ...input, repeat: monthly(32) })).toBe("pick when it repeats");
    expect(scheduleInputError({ ...input, repeat: yearly(2, 30) })).toBe("pick when it repeats");
    expect(scheduleInputError({ ...input, repeat: { every: "week", day: 1 } as never })).toBe(
      "pick when it repeats",
    );
  });

  it("reads a stored schedule, trimming the label", () => {
    expect(
      parseSchedule({
        ...input,
        label: " rent ",
        ownerUid: "u",
        ownerDocId: "d",
        nextDue: "2026-12-01",
      }),
    ).toEqual({
      ...input,
      ownerUid: "u",
      ownerDocId: "d",
      paused: false,
      nextDue: "2026-12-01",
    });
    expect(
      parseSchedule({ ...input, ownerUid: "u", ownerDocId: "d", after: "2026-12-06" })?.after,
    ).toBe("2026-12-06");
    expect(
      parseSchedule({ ...input, ownerUid: "u", ownerDocId: "d", after: "today" }),
    ).not.toHaveProperty("after");
    expect(parseSchedule({ ...input, ownerDocId: "d" })).toBeNull();
    expect(parseSchedule(null)).toBeNull();
  });
});

describe("scheduleCategoryState", () => {
  it("logs into a fixed category", () => {
    expect(scheduleCategoryState([{ id: "housing" }], "housing")).toBe("log");
    expect(scheduleCategoryState([{ id: "gym", fixed: true }], "gym")).toBe("log");
  });

  it("pauses when it's archived, no longer fixed or now a sublog", () => {
    expect(scheduleCategoryState([{ id: "housing", archived: true }], "housing")).toBe("pause");
    expect(scheduleCategoryState([{ id: "housing", fixed: false }], "housing")).toBe("pause");
    expect(scheduleCategoryState([{ id: "food" }], "food")).toBe("pause");
    expect(
      scheduleCategoryState([{ id: "gym", fixed: true, sublog: { linkId: "x" } }], "gym"),
    ).toBe("pause");
  });

  it("drops when the category is gone", () => {
    expect(scheduleCategoryState([{ id: "food" }], "housing")).toBe("drop");
  });
});

describe("repeatedEntryFor", () => {
  const at = Date.parse("2026-12-06T12:00:00Z");
  const schedule = {
    categoryId: "rent",
    ownerUid: "u",
    after: "2026-12-06",
    amount: 1000,
    currency: "CAD",
    createdAtMs: at,
  };
  const entry = (id: string, overrides: Partial<RepeatCandidate> = {}): RepeatCandidate => ({
    id,
    categoryId: "rent",
    authorUid: "u",
    date: "2026-12-06",
    amount: 1000,
    currency: "CAD",
    createdAtMs: at - 2000,
    ...overrides,
  });

  it("finds the owner's entry on the schedule's after day, logged just before it", () => {
    expect(repeatedEntryFor(schedule, [entry("e1")])).toEqual({ entryId: "e1", by: "after" });
    // Its amount may have been edited since: the day is what counts.
    expect(repeatedEntryFor(schedule, [entry("e1", { amount: 5 })])).toMatchObject({
      entryId: "e1",
    });
  });

  it("passes over entries that aren't the one it repeats", () => {
    const others = [
      entry("other-day", { date: "2026-12-05" }),
      entry("someone-else", { authorUid: "v" }),
      entry("other-category", { categoryId: "food" }),
      entry("already-marked", { scheduleId: "s0" }),
      entry("a-refund", { kind: "credit" }),
      entry("long-before", { createdAtMs: at - REPEATED_ENTRY_WINDOW_MS - 1 }),
      entry("after-it", { createdAtMs: at + 1 }),
      entry("no-time", { createdAtMs: null }),
    ];
    expect(repeatedEntryFor(schedule, others)).toEqual({
      entryId: null,
      reason: "none",
      candidates: [],
    });
  });

  it("picks none when two fit", () => {
    expect(repeatedEntryFor(schedule, [entry("e1"), entry("e2")])).toEqual({
      entryId: null,
      reason: "ambiguous",
      candidates: ["e1", "e2"],
    });
  });

  it("without after, goes by timing and the same amount and currency", () => {
    const { after: _, ...noAfter } = schedule;
    expect(repeatedEntryFor(noAfter, [entry("e1")])).toEqual({ entryId: "e1", by: "timing" });
    expect(repeatedEntryFor(noAfter, [entry("e1", { amount: 999 })])).toMatchObject({
      entryId: null,
    });
    expect(repeatedEntryFor(noAfter, [entry("e1", { currency: "USD" })])).toMatchObject({
      entryId: null,
    });
  });
});
