import dayjs from "@/utils/configuredDayjs";
import { Currency } from "@/types/user";
import { CurrencyAmounts, LedgerCategory, LedgerMonth } from "@/types/ledger";
import { currenciesByCount, orderCurrencies } from "@/utils/currency";
import {
  budgetSummary,
  buildInsights,
  elapsedDays,
  topFlexibleCategory,
} from "@/utils/ledgerStats";
import { BuddyMood, FACES, MOOD_SCALE, pick, ScaleMood } from "./faces";
import { DaySpending, daySpending, everydayMonths } from "./buddyCheckIn";
import { BuddyLocal, Hemisphere, Season, seasonOf } from "./buddyLocal";

/** The buddy sleeps from 23:00 until 07:00 in the viewer's own timezone. */
export const BUDDY_SLEEP_FROM = 23;
export const BUDDY_WAKE_AT = 7;

export const isBuddyAsleep = (localHour: number): boolean =>
  localHour >= BUDDY_SLEEP_FROM || localHour < BUDDY_WAKE_AT;

export type PartOfDay = "morning" | "afternoon" | "evening";

export const partOfDay = (localHour: number): PartOfDay =>
  localHour >= 5 && localHour < 12
    ? "morning"
    : localHour >= 12 && localHour < 17
      ? "afternoon"
      : "evening";

/** Today, for the lines about the day rather than the month. */
export type DayFacts = {
  /**
   * Today's spending so far against a typical spending day. Absent in shared logs: the
   * log's spending is everyone's, and nobody is judged on someone else's.
   */
  spending?: DaySpending;
  yesterday?: DaySpending;
  /**
   * With spending "elsewhere": the title of a log the person spent in today. Absent in
   * shared logs, like spending.
   */
  elsewhere?: string;
  /** Today was confirmed as a no-spend day. */
  noSpend: boolean;
  /** 0 = Sunday. */
  weekday: number;
  /** 1 = January, for the calendar lines (the holiday season, Valentine's Day). */
  month: number;
  dayOfMonth: number;
  partOfDay: PartOfDay;
  /** Where they live: only with a city saved and the setting on. */
  season?: Season;
  /** Weather and holidays there, once the lookup is in. */
  local?: BuddyLocal;
};

/** What the speech bubble can talk about. */
export type BuddyFacts = {
  currency?: Currency;
  hasBudget: boolean;
  /** Share of the budget spent, 0–1+ (budgeted months). */
  used?: number;
  budget?: number;
  spent?: number;
  projected?: number | null;
  daysLeft: number;
  /** This month so far vs the same point last month, as a fraction (+0.2 = 20% more). */
  change?: number | null;
  /** Confirmed no-spend days in a row, up to today (confirmedNoSpendStreak). */
  noSpendDays: number;
  /** The biggest everyday category; fixed costs (rent, bills) never count. */
  topCategory?: string;
  /** Absent: only the month lines. */
  day?: DayFacts;
  /**
   * A log with other members. Its totals are everyone's, so the buddy doesn't judge
   * them: no pace or trend moods, no light or heavy days, only its neutral lines
   * (buddyComments SHARED_LINES). The person's own no-spend days still count.
   */
  shared?: boolean;
};

export type BuddyState = {
  mood: BuddyMood;
  asleep: boolean;
  facts: BuddyFacts;
  /** Stable for the day: picks faces and lines, and jitters the thresholds a little. */
  seed: number;
};

/** A small string hash (FNV-1a), for picks that stay put all day. */
export const daySeed = (ledgerId: string, today: string): number => {
  let h = 0x811c9dc5;
  for (const ch of `${ledgerId}:${today}`) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
};

/** ±0.05, fixed for the day: the buddy has its moods. */
const jitterOf = (seed: number) => (((seed % 1000) / 1000) * 2 - 1) * 0.05;

const step = (mood: ScaleMood, by: number): ScaleMood => {
  const i = MOOD_SCALE.indexOf(mood) + by;
  return MOOD_SCALE[Math.max(0, Math.min(MOOD_SCALE.length - 1, i))];
};

/** Budgeted months: how fast the budget is going relative to how much month has gone. */
export const moodForPace = (pace: number, jitter = 0): ScaleMood => {
  const p = pace + jitter;
  if (p > 1.25) return "worried";
  if (p > 1.05) return "wary";
  if (p > 0.8) return "content";
  if (p > 0.5) return "happy";
  return "delighted";
};

/** No budget: spending so far against the same point last month. */
export const moodForChange = (change: number, jitter = 0): ScaleMood => {
  const c = change + jitter;
  if (c > 0.3) return "worried";
  if (c > 0.1) return "wary";
  if (c > -0.1) return "content";
  if (c > -0.3) return "happy";
  return "delighted";
};

/**
 * Confirmed no-spend days in a row, counting back from today, or from yesterday while today
 * is still open. Only days the person confirmed count (users/{id}/noSpendDays): a day with
 * nothing logged may just have been forgotten.
 */
export const confirmedNoSpendStreak = (days: ReadonlySet<string>, today: string): number => {
  let day = dayjs(today);
  if (!days.has(day.format("YYYY-MM-DD"))) day = day.subtract(1, "day");
  let streak = 0;
  while (days.has(day.format("YYYY-MM-DD"))) {
    streak++;
    day = day.subtract(1, "day");
  }
  return streak;
};

const largest = (totals: CurrencyAmounts): Currency | undefined =>
  currenciesByCount(new Map(Object.entries(totals).map(([c, n]) => [c, n ?? 0])))[0];

/**
 * The buddy's mood for the current month. Deliberately not a straight read-out of the
 * numbers:
 * - thresholds wobble a little day to day;
 * - a few confirmed no-spend days in a row cheer it up a step;
 * - it only gets properly delighted once the month is a few days in.
 * Over budget is always alarming, though.
 *
 * In a shared log (`shared`) none of that applies: the totals are everyone's, and nobody
 * is punished or rewarded for someone else's habits. It stays content (idle with nothing
 * logged), and only the person's own confirmed no-spend days cheer it up.
 */
export const buddyMood = ({
  ledgerId,
  categories,
  monthlyBudget,
  today,
  localHour,
  confirmedNoSpend,
  hemisphere,
  local,
  shared = false,
  spentElsewhere = false,
  elsewhereTitle,
  current: currentMonth,
  previous: previousMonth,
}: {
  ledgerId: string;
  categories: ReadonlyArray<LedgerCategory>;
  /** The log's monthly totals (Ledger.monthlyBudget). */
  monthlyBudget?: CurrencyAmounts;
  /** Days the person confirmed as no-spend days (useNoSpendDays). */
  confirmedNoSpend?: ReadonlySet<string>;
  current?: LedgerMonth | null;
  previous?: LedgerMonth | null;
  /** "YYYY-MM-DD" in the viewer's timezone. */
  today: string;
  localHour: number;
  /** Of the person's city (users.placeCoords), for the season. */
  hemisphere?: Hemisphere | null;
  /** Weather and holidays in their city (useBuddyLocal). */
  local?: BuddyLocal | null;
  /** The log has other members (see BuddyFacts.shared). */
  shared?: boolean;
  /**
   * The person spent in another of their logs today (useLoggedDaysElsewhere), so an empty
   * day here isn't taken for a no-spend day.
   */
  spentElsewhere?: boolean;
  /** That log's title, for the line that names it. */
  elsewhereTitle?: string | null;
}): BuddyState => {
  // Loans and paybacks (split costs) and fixed costs (rent, bills) are money out, but no
  // habit for the buddy to judge: they're out of the days and totals (everydayMonths).
  // byCategory stays whole, for the budget, which sets fixed costs aside itself.
  const { current, previous } = everydayMonths(
    { current: currentMonth, previous: previousMonth },
    categories,
  );
  const month = today.slice(0, 7);
  const seed = daySeed(ledgerId, today);
  const asleep = isBuddyAsleep(localHour);
  const days = dayjs(`${month}-01`).daysInMonth();
  const elapsed = Math.max(1, elapsedDays(month, today));
  const daysLeft = days - elapsed + 1;

  const totals = current?.totals ?? {};
  const agg = current ?? { entryCount: 0, totals: {}, byCategory: {}, byMember: {}, byDay: {} };

  // Every budgeted currency, worst pace first. The buddy judges the discretionary budget
  // only: fixed costs paid in a lump (rent on the 1st) aren't a sign of going too fast,
  // nor, when they fill a monthly total, of being over it.
  const budgetedIn = orderCurrencies([
    ...Object.keys(monthlyBudget ?? {}),
    ...categories.flatMap((c) => Object.keys(c.budget ?? {})),
  ]);
  const budgeted = budgetedIn
    .flatMap((currency) => {
      const summary = budgetSummary({
        month,
        today,
        currency,
        agg,
        categories,
        totals: monthlyBudget,
        previous,
      });
      if (!summary) return [];
      return [{ currency, summary, pace: summary.pace }];
    })
    .sort(
      (a, b) =>
        Number(b.summary.discretionary.over) - Number(a.summary.discretionary.over) ||
        (b.pace ?? 0) - (a.pace ?? 0),
    );

  const focus = budgeted[0]?.currency ?? largest(totals);
  const insights = focus
    ? buildInsights({ month, today, currency: focus, agg, previous, categories })
    : null;

  const facts: BuddyFacts = {
    currency: focus,
    hasBudget: budgeted.length > 0,
    daysLeft,
    noSpendDays: confirmedNoSpend ? confirmedNoSpendStreak(confirmedNoSpend, today) : 0,
    change: shared ? null : (insights?.vsLastMonth?.change ?? null),
    topCategory: focus ? topFlexibleCategory(agg, focus, categories)?.name : undefined,
    ...(shared ? { shared } : {}),
    day: {
      ...(shared
        ? {}
        : {
            spending: daySpending(today, { current, previous }, { spentElsewhere }),
            ...(spentElsewhere && elsewhereTitle ? { elsewhere: elsewhereTitle } : {}),
            yesterday: daySpending(dayjs(today).subtract(1, "day").format("YYYY-MM-DD"), {
              current,
              previous,
            }),
          }),
      noSpend: !!confirmedNoSpend?.has(today),
      weekday: dayjs(today).day(),
      month: Number(today.slice(5, 7)),
      dayOfMonth: Number(today.slice(8, 10)),
      partOfDay: partOfDay(localHour),
      ...(hemisphere ? { season: seasonOf(Number(today.slice(5, 7)), hemisphere) } : {}),
      ...(local ? { local } : {}),
    },
  };

  if (!current?.entryCount && !budgeted.some((b) => b.summary.spent > 0)) {
    return { mood: "idle", asleep, facts, seed };
  }

  const jitter = jitterOf(seed);
  let mood: ScaleMood;
  if (budgeted.length) {
    const { summary, pace } = budgeted[0];
    const { discretionary } = summary;
    Object.assign(facts, {
      used: discretionary.used,
      budget: discretionary.budget,
      spent: discretionary.spent,
      projected: discretionary.projected,
    });
    if (shared) {
      mood = "content";
    } else if (discretionary.over) {
      return { mood: "alarmed", asleep, facts, seed };
    } else {
      // Only fixed costs budgeted: nothing to judge the pace by.
      mood = pace === null ? "content" : moodForPace(pace, jitter);
      // Too early in the month to be sure it's going that well.
      if (mood === "delighted" && elapsed < 3) mood = "happy";
    }
  } else {
    facts.spent = focus ? (totals[focus] ?? 0) : 0;
    // In a shared log facts.change is null, so it stays content.
    mood = typeof facts.change === "number" ? moodForChange(facts.change, jitter) : "content";
  }

  // A few days in a row without spending puts it in a better mood. These are the person's
  // own confirmed days, so they count in shared logs too.
  if (facts.noSpendDays >= 3) mood = step(mood, 1);

  return { mood, asleep, facts, seed };
};

/** The face the buddy rests on for this state (asleep at night), stable for the day. */
export const restingFace = (state: Pick<BuddyState, "mood" | "asleep" | "seed">): string =>
  pick(FACES[state.asleep ? "asleep" : state.mood].resting, state.seed);
