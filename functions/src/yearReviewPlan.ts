/**
 * The year in review: one person's year across every financial log they're in (their own
 * entries only), plus their no-spend days, knick-knacks, achievements, friends and posts.
 *
 * Pure: yearReview.ts reads the docs and passes them in as plain values (times in ms), and
 * the result is cached at users/{id}/yearReviews/{year}. The app picks the slides to show
 * from it (src/features/yearReview). Every optional value is null, never undefined, so the
 * result can be written to Firestore as is. Keep this file dependency-free apart from the
 * pure helpers it imports, so the web app can import its types.
 */

import {
  INCOME_CATEGORY,
  isCredit,
  isIncome,
  isOneOff,
  isPayment,
  spendingEffect,
  spendingOf,
} from "./ledgerAggregate";
import { DEFAULT_FIXED_IDS } from "./ledgerBudget";
import { NoteHabit, topHabits } from "./noteKeywords";

/** The recap opens on this day of December, in the person's own zone. */
export const REVIEW_OPENS_ON = "12-24";

/**
 * Until this day of the next January (local) entries can still be logged against the year,
 * so a cached review goes stale; from then on it's final.
 */
export const REVIEW_FINAL_ON = "01-02";

/** How long a review of a year that can still change is served from the cache. */
export const REVIEW_CACHE_MS = 6 * 60 * 60 * 1000;

/**
 * And a final one: past entries can still be corrected later, so even a closed year is
 * rebuilt now and then, just rarely (it's opened rarely after January).
 */
export const FINAL_REVIEW_CACHE_MS = 24 * 60 * 60 * 1000;

/**
 * Bumped whenever what a review holds changes, so cached ones built the old way are
 * rebuilt (isCacheFresh) rather than served without the new fields.
 * 2: fixed costs kept out of the everyday stats (fixedSpend).
 * 3: categoriesWithFixed, the categories again with fixed costs counted.
 * 4: split costs count the person's share of what they logged, whoever paid.
 */
export const REVIEW_PLAN_VERSION = 4;

/** How many top categories, habits and shared logs the review keeps. */
export const TOP_CATEGORIES = 5;
export const TOP_HABITS = 3;
export const TOP_SHARED_LOGS = 2;

/** How many friends (and log mates) the review names for the avatar mosaics. */
export const MAX_FRIENDS_SHOWN = 24;
export const MAX_MEMBERS_SHOWN = 12;

/** How many of the year's finds the review names for the shelf. */
export const MAX_FINDS_SHOWN = 12;

/** One character per day of the year in `calendar`. */
export const CALENDAR_LOGGED = "L";
export const CALENDAR_NO_SPEND = "N";
export const CALENDAR_EMPTY = ".";

export type ReviewAmounts = { [currency: string]: number };

export type ReviewLedger = {
  id: string;
  title: string;
  /** Category names and fixed flags, archived ones included (old entries still use them). */
  categories: ReadonlyArray<{ id: string; name: string; fixed?: boolean }>;
  /** When the log was made, and whether this person made it. */
  createdAtMs: number | null;
  startedByMe: boolean;
  /** The other members' users/ doc ids. */
  otherMemberIds: ReadonlyArray<string>;
  /** Everyone's entries dated in the year (from its month docs); null when not read. */
  entriesInYear: number | null;
};

/**
 * What an entry the person logged did to their own spending: their share of it, whoever
 * paid (split costs, Dec 2026). A payment is none.
 */
const ownSpend = (e: ReviewEntry): number =>
  e.authorUid ? spendingOf(e, e.authorUid) : spendingEffect(e);

export type ReviewEntry = {
  ledgerId: string;
  amount: number;
  currency: string;
  categoryId: string;
  kind?: string;
  date: string; // YYYY-MM-DD
  note?: string;
  /** Split costs: someone without an account paid it. */
  paidBy?: string;
  /** Who logged it: the person the review is for. */
  authorUid?: string;
  /** Split costs: the split it was stamped with, so the person's share counts (ownSpend). */
  split?: unknown;
  /** A scheduled payment's entry: a fixed cost, whatever its category. */
  scheduleId?: string;
  /** "Don't count in my budget": a one-off is everyday spending even in a fixed category. */
  oneOff?: boolean;
};

export type ReviewFind = {
  item: string;
  source: string; // found | gift | milestone | special | granted
  foundAtMs: number | null;
  giftedAtMs: number | null;
};

export type ReviewPost = {
  createdAtMs: number;
  groupId: string;
  commentCount: number;
  /** Reactions by other people (the author's own are left out by the caller or here). */
  reactions: Record<string, string[]>;
};

export type YearReviewInput = {
  year: number;
  /** The person's users/ doc id, to leave their own reactions out. */
  userDocId: string;
  defaultCurrency: string | null;
  ledgers: ReadonlyArray<ReviewLedger>;
  /** Their own entries dated in the year. */
  entries: ReadonlyArray<ReviewEntry>;
  /** Their confirmed no-spend days ("YYYY-MM-DD"). */
  noSpendDays: ReadonlyArray<string>;
  /** Their knick-knack collection as it stands (finds they gave away are gone from it). */
  finds: ReadonlyArray<ReviewFind>;
  /** Gifts they gave: the recipients' copies, with `giftedAtMs`. */
  giftsGiven: ReadonlyArray<{ item: string; giftedAtMs: number | null }>;
  achievements: ReadonlyArray<{ type: string; unlockedAtMs: number | null }>;
  /** Accepted friendships: the friend's users/ doc id, and when. */
  friendships: ReadonlyArray<{ friendId: string; acceptedAtMs: number | null }>;
  posts: ReadonlyArray<ReviewPost>;
  /** Rarity per knick-knack id, to name the rarest find. */
  rarityOf: (item: string) => string | null;
};

export type ReviewCategory = {
  key: string; // `${ledgerId}:${categoryId}`
  name: string;
  logTitle: string;
  amount: number;
  /** Of everything spent in the main currency's categories (YearReview.categorySpend). */
  share: number;
  entryCount: number;
  /**
   * Some of it was a fixed cost. Always false in topCategories, which leaves fixed costs
   * out; in categoriesWithFixed, the rows with rent, bills or scheduled payments in them.
   */
  fixed: boolean;
};

export type ReviewHabit = NoteHabit;

export type ReviewSharedLog = {
  title: string;
  /** Other members' users/ doc ids, for avatars (at most MAX_MEMBERS_SHOWN). */
  memberIds: string[];
  /** Everyone in it, this person included. */
  memberCount: number;
  /** Everyone's entries in the year, and this person's. */
  entries: number;
  mine: number;
};

export type ReviewFriend = { id: string; isNew: boolean };

export type YearReview = {
  year: number;
  /** The currency the amounts below (months, categories…) are in; null with no spending. */
  mainCurrency: string | null;
  /** Net spending per currency, main first. */
  totals: Array<{ currency: string; amount: number }>;
  income: ReviewAmounts | null;
  entryCount: number;
  /** Days with at least one entry. */
  daysLogged: number;
  /** The most days in a row with an entry. */
  longestLoggingRun: number;
  firstEntryDate: string | null;
  /**
   * The year day by day from 1 January, one character each: "L" logged something, "N" a
   * confirmed no-spend day, "." neither. 365 or 366 long.
   */
  calendar: string;
  /**
   * Everyday spending in the main currency for each month, January first (12 values).
   * Fixed costs (rent, bills, scheduled payments: isFixedEntry) are left out here and in
   * every stat about spending habits (months, weekdays, categories, habits, the biggest
   * spend); only `totals`, `fixedSpend` and `fixedShare` count them.
   */
  months: number[];
  /** Entries per month (all currencies), January first. */
  monthEntryCounts: number[];
  /** Among months with entries: index 0–11, or null. */
  biggestMonth: number | null;
  quietestMonth: number | null;
  /** Spending entries per weekday, Monday first (7 values). */
  weekdays: number[];
  /** 0 = Monday … 6 = Sunday, by entry count; null with no entries. */
  busiestWeekday: number | null;
  /** Weekend share of the main currency's everyday spending; null with none. */
  weekendShare: number | null;
  topCategories: ReviewCategory[];
  /**
   * What the categories' shares are of: the sum of every category that came out spent
   * (refunds net off their own category). Not the net total, which a refund booked to
   * another category can bring to zero while purchases remain.
   */
  categorySpend: number;
  /** How many (everyday) categories they spent in. */
  categoryCount: number;
  /**
   * The top categories again with fixed costs counted, shown quietly under the everyday
   * ones (user, 25 Dec 2026). Shares are of categoryWithFixedSpend. Empty with no fixed
   * costs, where it would only repeat topCategories.
   */
  categoriesWithFixed: ReviewCategory[];
  categoryWithFixedSpend: number;
  /** Fixed costs in the main currency, net of refunds, and their share of its total. */
  fixedSpend: number;
  fixedShare: number | null;
  /** Words and phrases they kept writing in notes ("coffee" in "iced coffee"). */
  habits: ReviewHabit[];
  /** The biggest single spending entry in the main currency. */
  biggestEntry: { amount: number; note: string | null; date: string; category: string } | null;
  /** How many logs they logged in, and how many they started this year. */
  logsUsed: number;
  logsStarted: number;
  noSpendDays: number;
  longestNoSpendRun: number;
  knickKnacks: {
    found: number;
    /** Distinct items found this year. */
    kinds: number;
    rarest: { item: string; rarity: string } | null;
    /** The distinct items found, rarest first (at most MAX_FINDS_SHOWN). */
    items: string[];
    giftsReceived: number;
    giftsGiven: number;
  };
  achievements: string[];
  /**
   * Friends made this year, and everyone who was a friend by its end, among the friends
   * the person still has: a removed friendship leaves no record, and isn't brought back.
   */
  friendsMade: number;
  friendCount: number;
  /** For the mosaic: new friends first (at most MAX_FRIENDS_SHOWN). */
  friends: ReviewFriend[];
  /** Logs shared with others that this person logged in, busiest first. */
  sharedLogs: ReviewSharedLog[];
  posts: {
    count: number;
    socialLogs: number;
    reactionsReceived: number;
    comments: number;
  };
};

/** Rarity order for "rarest": the later, the rarer. */
const RARITY_RANK = ["super_common", "common", "rare", "milestone", "special"];

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The local-ish calendar year of a time: UTC is close enough for counting finds and friends. */
const inYear = (ms: number | null, year: number): boolean =>
  ms != null && new Date(ms).getUTCFullYear() === year;

/** 0 = Monday … 6 = Sunday, for a "YYYY-MM-DD". */
export const weekdayOf = (date: string): number =>
  (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;

/** The longest run of consecutive days in a set of "YYYY-MM-DD" strings. */
export const longestRun = (days: Iterable<string>): number => {
  const sorted = [...new Set(days)].sort();
  let best = 0;
  let run = 0;
  let prev: number | null = null;
  for (const day of sorted) {
    const t = Date.parse(`${day}T00:00:00Z`);
    run = prev != null && t - prev === 86_400_000 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = t;
  }
  return best;
};

/**
 * The currency the review's amounts are in: the person's default if they spent in it,
 * otherwise the one they logged most purchases in. Money in (income, refunds) doesn't
 * count: a refund alone mustn't pick a currency with nothing spent in it.
 */
export const mainCurrencyOf = (
  entries: ReadonlyArray<ReviewEntry>,
  defaultCurrency: string | null,
): string | null => {
  const counts = new Map<string, number>();
  for (const e of entries) {
    // Only what was theirs to spend: a cost with no share of theirs picks no currency.
    if (isIncome(e) || isCredit(e) || ownSpend(e) === 0) continue;
    counts.set(e.currency, (counts.get(e.currency) ?? 0) + 1);
  }
  if (defaultCurrency && counts.has(defaultCurrency)) return defaultCurrency;
  let best: string | null = null;
  for (const [currency, count] of counts) {
    if (best == null || count > (counts.get(best) ?? 0)) best = currency;
  }
  return best;
};

/**
 * A fixed cost: in one of its log's fixed categories (by the category's own flag, else the
 * default fixed ids), or a scheduled payment's entry. A one-off in a fixed category is
 * everyday spending, as it is for no-spend days (isFixedSpend). Income never is.
 */
export const isFixedEntry = (
  e: ReviewEntry,
  categories: ReviewLedger["categories"] | undefined,
): boolean => {
  if (isIncome(e)) return false;
  if (typeof e.scheduleId === "string") return true;
  if (isOneOff(e)) return false;
  const category = categories?.find((c) => c.id === e.categoryId);
  return category?.fixed ?? DEFAULT_FIXED_IDS.includes(e.categoryId);
};

const isValidEntry = (e: ReviewEntry, year: number): boolean =>
  typeof e.amount === "number" &&
  isFinite(e.amount) &&
  e.amount > 0 &&
  typeof e.currency === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(e.date) &&
  e.date.startsWith(`${year}-`);

/**
 * Spending per category (`${ledgerId}:${categoryId}`) in the main currency, net of
 * refunds, the top TOP_CATEGORIES with their share of what was spent; `fixed` marks a row
 * holding any entry `isFixed` says is a fixed cost.
 */
const rankCategories = (
  entries: ReviewEntry[],
  main: string | null,
  ledgers: Map<string, ReviewLedger>,
  isFixed: (e: ReviewEntry) => boolean,
): { top: ReviewCategory[]; spend: number; count: number } => {
  const categories = new Map<string, ReviewCategory>();
  for (const e of entries) {
    if (e.currency !== main || e.categoryId === INCOME_CATEGORY) continue;
    const ledger = ledgers.get(e.ledgerId);
    const category = ledger?.categories.find((c) => c.id === e.categoryId);
    const key = `${e.ledgerId}:${e.categoryId}`;
    const row = categories.get(key) ?? {
      key,
      name: category?.name ?? e.categoryId,
      logTitle: ledger?.title ?? "",
      amount: 0,
      share: 0,
      entryCount: 0,
      fixed: false,
    };
    row.amount = round2(row.amount + ownSpend(e));
    // Counted as the amount is: a cost with no share of theirs is in neither.
    if (!isCredit(e) && ownSpend(e) !== 0) row.entryCount += 1;
    if (isFixed(e) && ownSpend(e) !== 0) row.fixed = true;
    categories.set(key, row);
  }
  const spent = [...categories.values()].filter((c) => c.amount > 0);
  const spend = round2(spent.reduce((n, c) => n + c.amount, 0));
  const top = spent
    .sort((a, b) => b.amount - a.amount)
    .slice(0, TOP_CATEGORIES)
    .map((c) => ({ ...c, share: spend > 0 ? c.amount / spend : 0 }));
  return { top, spend, count: spent.length };
};

export const buildYearReview = (input: YearReviewInput): YearReview => {
  const { year } = input;
  // Payments (split costs: loans and paybacks) move money between people; the review is
  // about spending habits, so it leaves them out.
  const entries = input.entries.filter((e) => isValidEntry(e, year) && !isPayment(e));
  const ledgers = new Map(input.ledgers.map((l) => [l.id, l]));
  const main = mainCurrencyOf(entries, input.defaultCurrency);
  const isFixed = (e: ReviewEntry) => isFixedEntry(e, ledgers.get(e.ledgerId)?.categories);
  // Rent and bills say little about habits: the stats below are about everyday spending.
  const everyday = entries.filter((e) => !isFixed(e));
  let fixedSpend = 0;
  for (const e of entries) if (e.currency === main && isFixed(e)) fixedSpend += ownSpend(e);
  fixedSpend = round2(fixedSpend);

  // Totals and income per currency.
  const totals: ReviewAmounts = {};
  const income: ReviewAmounts = {};
  for (const e of entries) {
    if (isIncome(e)) income[e.currency] = round2((income[e.currency] ?? 0) + e.amount);
    else totals[e.currency] = round2((totals[e.currency] ?? 0) + ownSpend(e));
  }
  const totalList = Object.entries(totals)
    .map(([currency, amount]) => ({ currency, amount }))
    .sort((a, b) =>
      a.currency === main ? -1 : b.currency === main ? 1 : a.currency.localeCompare(b.currency),
    );

  // Days, months and weekdays.
  const days = new Set(entries.map((e) => e.date));
  const months = Array<number>(12).fill(0);
  const monthEntryCounts = Array<number>(12).fill(0);
  // Spending entries only (income isn't spending): which months and weekdays were busy.
  const monthSpendCounts = Array<number>(12).fill(0);
  const weekdayCounts = Array<number>(7).fill(0);
  let weekendSpend = 0;
  for (const e of entries) {
    const m = Number(e.date.slice(5, 7)) - 1;
    monthEntryCounts[m] += 1;
    // Only what was their spending (their share, whoever paid) counts below; anything
    // else is logging, counted above. Nor is a fixed cost a sign of a busy month or day.
    if (isIncome(e) || ownSpend(e) === 0 || isFixed(e)) continue;
    weekdayCounts[weekdayOf(e.date)] += 1;
    if (e.currency !== main) continue;
    monthSpendCounts[m] += 1;
    const effect = ownSpend(e);
    months[m] = round2(months[m] + effect);
    if (weekdayOf(e.date) >= 5) weekendSpend += effect;
  }
  const mainTotal = main ? (totals[main] ?? 0) : 0;
  const everydayTotal = round2(mainTotal - fixedSpend);
  const activeMonths = months
    .map((amount, i) => ({ amount, i }))
    .filter(({ i }) => monthSpendCounts[i] > 0);
  const biggestMonth = activeMonths.length
    ? activeMonths.reduce((a, b) => (b.amount > a.amount ? b : a)).i
    : null;
  // A quietest month only means something next to a busier one.
  const quietestMonth =
    activeMonths.length > 1 ? activeMonths.reduce((a, b) => (b.amount < a.amount ? b : a)).i : null;
  const busiestWeekday = weekdayCounts.some((n) => n > 0)
    ? weekdayCounts.indexOf(Math.max(...weekdayCounts))
    : null;

  // Everyday categories, in the main currency, across logs (each log's categories are its
  // own). A one-off in a fixed category stays under that category's name.
  const everydayCategories = rankCategories(everyday, main, ledgers, () => false);
  const topCategories = everydayCategories.top;
  const categorySpend = everydayCategories.spend;
  // And with fixed costs back in, for the quiet second list.
  const withFixed =
    fixedSpend > 0 ? rankCategories(entries, main, ledgers, isFixed) : { top: [], spend: 0 };

  // Habits: words and phrases inside notes, not only whole notes repeated.
  const habits = topHabits(
    everyday.filter((e) => !isIncome(e) && e.note).map((e) => e.note as string),
    TOP_HABITS,
  );

  // Shared logs: everyone's entries (month docs) next to this person's own.
  const mineByLedger = new Map<string, number>();
  for (const e of entries) mineByLedger.set(e.ledgerId, (mineByLedger.get(e.ledgerId) ?? 0) + 1);
  const sharedLogs = input.ledgers
    .filter((l) => l.otherMemberIds.length > 0 && (mineByLedger.get(l.id) ?? 0) > 0)
    .map((l) => {
      const mine = mineByLedger.get(l.id) ?? 0;
      return {
        title: l.title,
        memberIds: l.otherMemberIds.slice(0, MAX_MEMBERS_SHOWN),
        memberCount: l.otherMemberIds.length + 1,
        entries: Math.max(l.entriesInYear ?? 0, mine),
        mine,
      };
    })
    .sort((a, b) => b.entries - a.entries)
    .slice(0, TOP_SHARED_LOGS);

  // Friends by the year's end, the year's new ones first.
  const yearEndMs = Date.UTC(year + 1, 0, 1);
  const friendsByEnd = input.friendships
    .filter((f) => f.acceptedAtMs == null || f.acceptedAtMs < yearEndMs)
    .map((f) => ({ id: f.friendId, isNew: inYear(f.acceptedAtMs, year) }));
  const friends = [
    ...friendsByEnd.filter((f) => f.isNew),
    ...friendsByEnd.filter((f) => !f.isNew),
  ].slice(0, MAX_FRIENDS_SHOWN);

  // The biggest single spend, rent and bills aside: by the person's own share of it, as
  // every other figure here is, so half a 200 dinner is a 100 spend (PR #481 review).
  let biggest: YearReview["biggestEntry"] = null;
  for (const e of everyday) {
    if (e.currency !== main || isCredit(e)) continue;
    const share = ownSpend(e);
    if (share <= 0 || (biggest && share <= biggest.amount)) continue;
    const category = ledgers.get(e.ledgerId)?.categories.find((c) => c.id === e.categoryId);
    biggest = {
      amount: share,
      note: e.note?.trim() || null,
      date: e.date,
      category: category?.name ?? e.categoryId,
    };
  }

  // No-spend days.
  const noSpend = input.noSpendDays.filter((d) => d.startsWith(`${year}-`));

  // Knick-knacks. Finds given away left this collection, so "found" counts what's kept.
  const found = input.finds.filter((f) => f.source !== "gift" && inYear(f.foundAtMs, year));
  let rarest: YearReview["knickKnacks"]["rarest"] = null;
  for (const f of found) {
    const rarity = input.rarityOf(f.item);
    if (!rarity) continue;
    if (!rarest || RARITY_RANK.indexOf(rarity) > RARITY_RANK.indexOf(rarest.rarity)) {
      rarest = { item: f.item, rarity };
    }
  }

  // The shelf: each kind once, rarest first, then the most recently found.
  const latestFind = new Map<string, number>();
  for (const f of found)
    latestFind.set(f.item, Math.max(latestFind.get(f.item) ?? 0, f.foundAtMs ?? 0));
  const rank = (item: string) => RARITY_RANK.indexOf(input.rarityOf(item) ?? "");
  const items = [...latestFind.keys()]
    .sort((a, b) => rank(b) - rank(a) || (latestFind.get(b) ?? 0) - (latestFind.get(a) ?? 0))
    .slice(0, MAX_FINDS_SHOWN);

  // Posts and reactions from other people.
  const posts = input.posts.filter((p) => inYear(p.createdAtMs, year));
  const reactionsReceived = posts.reduce(
    (sum, p) =>
      sum +
      Object.entries(p.reactions ?? {})
        .filter(([by]) => by !== input.userDocId)
        .reduce((n, [, emoji]) => n + (Array.isArray(emoji) ? emoji.length : 0), 0),
    0,
  );

  return {
    year,
    mainCurrency: main,
    totals: totalList,
    income: Object.keys(income).length ? income : null,
    entryCount: entries.length,
    daysLogged: days.size,
    longestLoggingRun: longestRun(days),
    firstEntryDate: entries.length ? [...days].sort()[0] : null,
    calendar: calendarOf(year, days, new Set(noSpend)),
    months,
    monthEntryCounts,
    biggestMonth,
    quietestMonth,
    weekdays: weekdayCounts,
    busiestWeekday,
    weekendShare: everydayTotal > 0 ? round2(weekendSpend / everydayTotal) : null,
    topCategories,
    categorySpend,
    categoryCount: everydayCategories.count,
    categoriesWithFixed: withFixed.top,
    categoryWithFixedSpend: withFixed.spend,
    fixedSpend,
    fixedShare: mainTotal > 0 ? round2(fixedSpend / mainTotal) : null,
    habits,
    biggestEntry: biggest,
    logsUsed: new Set(entries.map((e) => e.ledgerId)).size,
    logsStarted: input.ledgers.filter((l) => l.startedByMe && inYear(l.createdAtMs, year)).length,
    noSpendDays: noSpend.length,
    longestNoSpendRun: longestRun(noSpend),
    knickKnacks: {
      found: found.length,
      kinds: new Set(found.map((f) => f.item)).size,
      rarest,
      items,
      giftsReceived: input.finds.filter((f) => f.source === "gift" && inYear(f.giftedAtMs, year))
        .length,
      giftsGiven: input.giftsGiven.filter((g) => inYear(g.giftedAtMs, year)).length,
    },
    achievements: input.achievements.filter((a) => inYear(a.unlockedAtMs, year)).map((a) => a.type),
    friendsMade: friendsByEnd.filter((f) => f.isNew).length,
    friendCount: friendsByEnd.length,
    friends,
    sharedLogs,
    posts: {
      count: posts.length,
      socialLogs: new Set(posts.map((p) => p.groupId).filter(Boolean)).size,
      reactionsReceived,
      comments: posts.reduce((n, p) => n + (p.commentCount || 0), 0),
    },
  };
};

/** The year as one character per day: see YearReview.calendar. */
export const calendarOf = (
  year: number,
  logged: ReadonlySet<string>,
  noSpend: ReadonlySet<string>,
): string => {
  let out = "";
  for (let t = Date.UTC(year, 0, 1); t < Date.UTC(year + 1, 0, 1); t += 86_400_000) {
    const day = new Date(t).toISOString().slice(0, 10);
    out += logged.has(day)
      ? CALENDAR_LOGGED
      : noSpend.has(day)
        ? CALENDAR_NO_SPEND
        : CALENDAR_EMPTY;
  }
  return out;
};

/** "YYYY-MM-DD" from which the year's review can be opened. */
export const reviewOpensOn = (year: number): string => `${year}-${REVIEW_OPENS_ON}`;

/** The earliest year getYearReview serves; the stats card and ?review= links agree. */
export const FIRST_REVIEW_YEAR = 2024;

/** Whether `year`'s review is open on the person's local `today`. */
export const isReviewOpen = (year: number, today: string): boolean =>
  Number.isInteger(year) && year >= FIRST_REVIEW_YEAR && today >= reviewOpensOn(year);

/** Whether `year`'s review can no longer change on the person's local `today`. */
export const isReviewFinal = (year: number, today: string): boolean =>
  today >= `${year + 1}-${REVIEW_FINAL_ON}`;

/** The dashboard pop-up asks until the end of this day of the next January (local). */
export const PROMPT_CLOSES_ON = "01-31";

/** Fewer of their own entries in the year than this and nobody is prompted (pop-up, push). */
export const PROMPT_MIN_ENTRIES = 7;

/** The push goes out from this local hour on the day the review opens. */
export const NOTICE_HOUR = 10;

/**
 * The year whose pop-up is showing on a local `today`: 24 Dec to 31 Jan. Null outside it.
 */
export const promptYear = (today: string): number | null => {
  const year = Number(today.slice(0, 4));
  if (isReviewOpen(year, today)) return year;
  return today <= `${year}-${PROMPT_CLOSES_ON}` ? year - 1 : null;
};

/**
 * The year whose push could be due at `now` anywhere on Earth: from 23 Dec (UTC), when
 * the first zones reach the 24th, to the end of 27 Dec, which leaves a few days for runs
 * that failed. Null the rest of the year, when the hourly job stops straight away.
 */
export const noticeRunYear = (now: number): number | null => {
  const d = new Date(now);
  const day = d.getUTCDate();
  return d.getUTCMonth() === 11 && day >= 23 && day <= 27 ? d.getUTCFullYear() : null;
};

/**
 * Whether the person's push is due: on or after 24 Dec in their zone, from 10:00 on the
 * day itself. Without a zone, UTC.
 */
export const isNoticeDue = ({
  year,
  today,
  hour,
}: {
  year: number;
  /** Their local date, "YYYY-MM-DD". */
  today: string;
  /** Their local hour, 0–23. */
  hour: number;
}): boolean =>
  today > reviewOpensOn(year) || (today === reviewOpensOn(year) && hour >= NOTICE_HOUR);

/** The fixed id of a year's inbox notification, so a second run can't make another. */
export const noticeId = (year: number): string => `year_review_${year}`;

/** Whether a cached review can be served as it is. */
export const isCacheFresh = ({
  final,
  computedAtMs,
  now,
  untrackedKey = "",
  cachedUntrackedKey = "",
  cachedPlanVersion,
}: {
  final: boolean;
  computedAtMs: number | null;
  now: number;
  /** The logs the person untracks now (untrackedKey()); a change means it's out of date. */
  untrackedKey?: string;
  /** The same, as it was when the cached review was worked out. */
  cachedUntrackedKey?: string;
  /** The REVIEW_PLAN_VERSION it was built with (absent before version 2). */
  cachedPlanVersion?: number;
}): boolean =>
  cachedPlanVersion === REVIEW_PLAN_VERSION &&
  untrackedKey === cachedUntrackedKey &&
  computedAtMs != null &&
  now - computedAtMs < (final ? FINAL_REVIEW_CACHE_MS : REVIEW_CACHE_MS);

/** The set of untracked log ids, as one comparable string (sorted, so order never matters). */
export const untrackedKey = (ids: Iterable<string>): string => [...ids].sort().join(",");
