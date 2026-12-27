import { describe, expect, it } from "vite-plus/test";
import type { YearReview } from "@/types/yearReview";
import { daysIn, howOften, pickSlides, shortDate, SLIDE_IDS, SLIDE_MOTIFS } from "../slides";
import { KNICK_KNACKS } from "@/features/ledger/buddy/knickknacks/catalog";
import { openReviewYear } from "@/utils/yearReviewWindow";

const empty: YearReview = {
  year: 2026,
  mainCurrency: null,
  totals: [],
  income: null,
  entryCount: 0,
  daysLogged: 0,
  longestLoggingRun: 0,
  firstEntryDate: null,
  calendar: ".".repeat(365),
  months: Array(12).fill(0),
  monthEntryCounts: Array(12).fill(0),
  biggestMonth: null,
  quietestMonth: null,
  weekdays: Array(7).fill(0),
  busiestWeekday: null,
  weekendShare: null,
  topCategories: [],
  categorySpend: 0,
  categoryCount: 0,
  categoriesWithFixed: [],
  categoryWithFixedSpend: 0,
  fixedSpend: 0,
  fixedShare: null,
  habits: [],
  biggestEntry: null,
  logsUsed: 0,
  logsStarted: 0,
  noSpendDays: 0,
  longestNoSpendRun: 0,
  knickKnacks: { found: 0, kinds: 0, rarest: null, items: [], giftsReceived: 0, giftsGiven: 0 },
  achievements: [],
  friendsMade: 0,
  friendCount: 0,
  friends: [],
  sharedLogs: [],
  posts: { count: 0, socialLogs: 0, reactionsReceived: 0, comments: 0 },
  final: false,
  computedAtMs: 0,
};

describe("pickSlides", () => {
  it("shows only hello and the finale for an empty year", () => {
    expect(pickSlides(empty)).toEqual(["hello", "finale"]);
  });

  it("keeps the fixed order and each slide's threshold", () => {
    const full: YearReview = {
      ...empty,
      totals: [{ currency: "CAD", amount: 100 }],
      quietestMonth: 1,
      categoryCount: 2,
      habits: [{ term: "coffee", count: 10, examples: [] }],
      busiestWeekday: 5,
      entryCount: 30,
      daysLogged: 14,
      biggestEntry: { amount: 50, note: null, date: "2026-03-01", category: "Food" },
      knickKnacks: { ...empty.knickKnacks, found: 1 },
      friendCount: 1,
      sharedLogs: [{ title: "Flat", memberIds: [], memberCount: 2, entries: 4, mine: 2 }],
    };
    expect(pickSlides(full)).toEqual([...SLIDE_IDS]);
    expect(
      pickSlides({ ...full, habits: [{ term: "coffee", count: 9, examples: [] }] }),
    ).not.toContain("habit");
    expect(pickSlides({ ...full, entryCount: 29 })).not.toContain("rhythm");
    expect(pickSlides({ ...full, daysLogged: 10, noSpendDays: 3 })).not.toContain("days");
  });

  it("gives every slide a knick-knack from the catalogue", () => {
    for (const id of SLIDE_IDS) expect(KNICK_KNACKS[SLIDE_MOTIFS[id]]).toBeDefined();
  });
});

describe("copy helpers", () => {
  it("says how often", () => {
    expect(howOften(142, 365)).toBe("about one every 2.6 days");
    expect(howOften(400, 365)).toBe("about once a day");
    expect(howOften(12, 365)).toBe("about one every 30 days");
    expect(howOften(0, 365)).toBe("");
  });

  it("formats days", () => {
    expect(shortDate("2026-07-03")).toBe("fri 3 jul");
    expect(daysIn(2026)).toBe(365);
    expect(daysIn(2028)).toBe(366);
  });
});

describe("openReviewYear", () => {
  it("is this year from 24 Dec, last year before it", () => {
    expect(openReviewYear("2026-12-23")).toBe(2025);
    expect(openReviewYear("2026-12-24")).toBe(2026);
    expect(openReviewYear("2027-01-15")).toBe(2026);
  });
});
