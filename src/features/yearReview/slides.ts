import type { KnickKnackId } from "@/features/ledger/buddy/knickknacks/catalog";
import type { YearReview } from "@/types/yearReview";

/**
 * The year in review's slides, in their one fixed order (user, 5 Dec 2026), and when each
 * shows. Each is shown only when it has something worth saying, so a short year gets a
 * short show; "hello" and the finale always come.
 */
export const SLIDE_IDS = [
  "hello",
  "total",
  "months",
  "categories",
  "habit",
  "rhythm",
  "days",
  "big",
  "shelf",
  "friends",
  "together",
  "finale",
] as const;

export type SlideId = (typeof SLIDE_IDS)[number];

/** A habit needs this many notes to be one. */
export const MIN_HABIT_NOTES = 10;
/** Weekdays only mean something with this many entries behind them. */
export const MIN_RHYTHM_ENTRIES = 30;
/** The calendar needs this many days with something on them. */
export const MIN_CALENDAR_DAYS = 14;

const SHOWS: Record<SlideId, (r: YearReview) => boolean> = {
  hello: () => true,
  total: (r) => r.totals.some((t) => t.amount > 0),
  months: (r) => r.quietestMonth != null,
  categories: (r) => r.categoryCount >= 2,
  habit: (r) => (r.habits[0]?.count ?? 0) >= MIN_HABIT_NOTES,
  rhythm: (r) => r.busiestWeekday != null && r.entryCount >= MIN_RHYTHM_ENTRIES,
  days: (r) => r.daysLogged + r.noSpendDays >= MIN_CALENDAR_DAYS,
  big: (r) => r.biggestEntry != null,
  shelf: (r) => r.knickKnacks.found > 0,
  friends: (r) =>
    r.friendCount > 0 ||
    r.knickKnacks.giftsGiven > 0 ||
    r.knickKnacks.giftsReceived > 0 ||
    r.posts.count > 0,
  together: (r) => r.sharedLogs.length > 0,
  finale: () => true,
};

/** The slides this review shows, in order. */
export const pickSlides = (review: YearReview): SlideId[] =>
  SLIDE_IDS.filter((id) => SHOWS[id](review));

/**
 * A knick-knack on every slide, whether or not the person has one: a little picture in
 * the heading row, picked to suit the slide.
 */
export const SLIDE_MOTIFS: Record<SlideId, KnickKnackId> = {
  hello: "holly",
  total: "gold_coin",
  months: "maple_leaf",
  categories: "acorn",
  habit: "mushroom",
  rhythm: "dragonfly",
  days: "paper_crane",
  big: "cherry_blossom",
  shelf: "heart_leaf",
  friends: "friendship_bracelet",
  together: "olive_branch",
  finale: "little_envelope",
};

/** Slides that can become a share card on their own (PR 3). */
export const SHAREABLE: ReadonlySet<SlideId> = new Set([
  "months",
  "categories",
  "habit",
  "rhythm",
  "days",
  "shelf",
]);

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];
const WEEKDAYS = [
  "mondays",
  "tuesdays",
  "wednesdays",
  "thursdays",
  "fridays",
  "saturdays",
  "sundays",
];

/** 0 = January. */
export const monthName = (index: number): string => MONTHS[index] ?? "";
/** 0 = Monday, plural ("saturdays"). */
export const weekdaysName = (index: number): string => WEEKDAYS[index] ?? "";

/** Days in `year`. */
export const daysIn = (year: number): number =>
  (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 86_400_000;

/** "about one every 2.6 days" for `count` uses across the days the person was around. */
export const howOften = (count: number, days: number): string => {
  if (count <= 0 || days <= 0) return "";
  const every = days / count;
  if (every <= 1.05) return "about once a day";
  if (every < 10) return `about one every ${every.toFixed(1).replace(/\.0$/, "")} days`;
  return `about one every ${Math.round(every)} days`;
};

/** A share as a whole percent: 0.344 → "34%". */
export const percent = (share: number): string => `${Math.round(share * 100)}%`;

/** "fri 3 jul" for a "YYYY-MM-DD". */
export const shortDate = (date: string): string => {
  const d = new Date(`${date}T00:00:00Z`);
  const day = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"][d.getUTCDay()];
  return `${day} ${d.getUTCDate()} ${monthName(d.getUTCMonth()).slice(0, 3)}`;
};
