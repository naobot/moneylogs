import dayjs from "@/utils/configuredDayjs";
import { Currency } from "@/types/user";
import { CurrencyAmounts, LedgerCategory, LedgerMonth } from "@/types/ledger";
import { monthKeyOf } from "@/utils/ledger";
import { storage } from "@/platform";
import {
  EverydayMonth,
  hasDayCategories,
  MonthAggregate,
  withoutFixedCosts,
  withoutPayments,
} from "../../../../functions/src/ledgerAggregate";
import { fixedCategoryIds } from "../../../../functions/src/ledgerBudget";

/** The buddy checks in on its own from 17:00 in the viewer's timezone. */
export const CHECK_IN_FROM_HOUR = 17;
/** "Recent" spending: the days before today that today is measured against. */
export const CHECK_IN_WINDOW_DAYS = 14;
/** Days with spending needed in that window before a day can be compared at all. */
export const CHECK_IN_MIN_LOGGED_DAYS = 5;
/**
 * Days in that window with spending in a currency before a day can count as light in it.
 * Light means well under what the log usually sees, so a log that sees little or no
 * spending most days (a sublog for the odd purchase) has no usual to be under: a small day
 * there is just a day with something in it.
 */
export const LIGHT_MIN_SPEND_DAYS = 10;
/** A day counts as light at or below this share of a typical spending day. */
export const LIGHT_DAY_RATIO = 1 / 3;
/** A day counts as heavy above this multiple of a typical spending day. */
export const HEAVY_DAY_RATIO = 2;

/**
 * - quiet: nothing logged today yet.
 * - light: today is well under a typical spending day.
 */
export type CheckIn = "quiet" | "light";

/**
 * How a day's spending compares with a typical spending day before it:
 * - none: nothing logged, here or (as far as it was checked) in the person's other logs.
 * - elsewhere: nothing logged here, but the person spent in another of their logs that
 *   day, so it's no no-spend day (useLoggedDaysElsewhere).
 * - unknown: something logged, but too little history to compare with.
 * - light / usual / heavy: against the spending days in the 14 before it.
 */
export type DaySpending = "none" | "elsewhere" | "unknown" | "light" | "usual" | "heavy";

type MonthDoc = Pick<LedgerMonth, "month" | "byDay"> & {
  /** Set by everydayMonths: what fixed costs took that day (already out of byDay). */
  fixedByDay?: Record<string, CurrencyAmounts>;
};

type MonthDocs = {
  current?: MonthDoc | null;
  previous?: MonthDoc | null;
};

const docFor = (date: string, { current, previous }: MonthDocs) => {
  const month = monthKeyOf(date);
  return current?.month === month ? current : previous?.month === month ? previous : null;
};

/** One day's spending, from whichever of the two month docs holds it. */
export const dayAmounts = (date: string, docs: MonthDocs): CurrencyAmounts =>
  docFor(date, docs)?.byDay?.[date.slice(8, 10)] ?? {};

/** Whether fixed costs (rent, bills) were logged that day (everydayMonths). */
const hadFixedCosts = (date: string, docs: MonthDocs): boolean =>
  Object.values(docFor(date, docs)?.fixedByDay?.[date.slice(8, 10)] ?? {}).some(
    (n) => (n ?? 0) > 0,
  );

/**
 * The two months as the buddy judges them: loans and paybacks out (withoutPayments), and
 * fixed costs out of the days and totals (withoutFixedCosts), so rent day is neither a
 * heavy day nor a jump on last month. Both or neither: a month summarised before days
 * were split by category (hasDayCategories) keeps its fixed costs, and so does the other,
 * so this month is never compared with last month on different terms.
 */
export const everydayMonths = <T extends Partial<MonthAggregate>>(
  { current, previous }: { current?: T | null; previous?: T | null },
  categories: ReadonlyArray<Pick<LedgerCategory, "id" | "fixed">>,
): { current?: EverydayMonth<T> | null; previous?: EverydayMonth<T> | null } => {
  const fixed =
    hasDayCategories(current) && hasDayCategories(previous)
      ? fixedCategoryIds(categories)
      : new Set<string>();
  const everyday = (doc: T | null | undefined) =>
    doc ? withoutFixedCosts(withoutPayments(doc), fixed) : doc;
  return { current: everyday(current), previous: everyday(previous) };
};

const spentIn = (amounts: CurrencyAmounts): Currency[] =>
  (Object.keys(amounts) as Currency[]).filter((c) => (amounts[c] ?? 0) > 0);

/**
 * How `date` compares with the 14 days before it. Spending is the whole log's, so this is
 * only used in logs with one member (buddyMood leaves it out of shared logs). Only the
 * current and previous month docs are read, so for a date early in the month the window
 * may reach past them (those days count as unlogged).
 *
 * `spentElsewhere`: the person has spending of their own that day in another log (not a
 * fixed cost, as blocksNoSpend counts it). An empty day here is then "elsewhere", never
 * "none": the buddy mustn't ask about a no-spend day the server would turn down.
 */
export const daySpending = (
  date: string,
  docs: MonthDocs,
  { spentElsewhere = false }: { spentElsewhere?: boolean } = {},
): DaySpending => {
  const todays = dayAmounts(date, docs);
  const spentToday = spentIn(todays);
  // Only rent or bills: something was spent, but nothing everyday to judge.
  if (!spentToday.length) {
    if (hadFixedCosts(date, docs)) return "usual";
    return spentElsewhere ? "elsewhere" : "none";
  }

  const sums: CurrencyAmounts = {};
  const spendDays: Record<Currency, number> = {};
  let loggedDays = 0;
  for (let back = 1; back <= CHECK_IN_WINDOW_DAYS; back++) {
    const amounts = dayAmounts(dayjs(date).subtract(back, "day").format("YYYY-MM-DD"), docs);
    // A rent-only day has no everyday spending: it says nothing about a typical day.
    const spent = spentIn(amounts);
    if (spent.length) loggedDays++;
    for (const c of spent) {
      sums[c] = (sums[c] ?? 0) + amounts[c]!;
      spendDays[c] = (spendDays[c] ?? 0) + 1;
    }
  }
  if (loggedDays < CHECK_IN_MIN_LOGGED_DAYS) return "unknown";

  // Each currency against its own typical spending day; one with no history can't be light.
  const typical = (c: Currency) => (spendDays[c] ? sums[c]! / spendDays[c]! : null);
  const heavy = spentToday.some((c) => {
    const t = typical(c);
    return t !== null && todays[c]! > t * HEAVY_DAY_RATIO;
  });
  if (heavy) return "heavy";
  const under = spentToday.every((c) => {
    const t = typical(c);
    return t !== null && todays[c]! <= t * LIGHT_DAY_RATIO;
  });
  if (!under) return "usual";
  // Under a typical spending day, but the log rarely sees one: nothing usual to be under.
  return spentToday.every((c) => (spendDays[c] ?? 0) >= LIGHT_MIN_SPEND_DAYS) ? "light" : "unknown";
};

/**
 * Whether the buddy has something encouraging to say this evening, unprompted. The
 * window is the 14 days before today, so the current and previous month docs cover it.
 */
export const eveningCheckIn = ({
  today,
  localHour,
  current,
  previous,
  categories = [],
  shared = false,
  spentElsewhere = false,
}: MonthDocs & {
  /** The log's categories: fixed costs don't make a day heavy, light or empty (everydayMonths). */
  categories?: ReadonlyArray<Pick<LedgerCategory, "id" | "fixed">>;
  /** "YYYY-MM-DD" in the viewer's timezone. */
  today: string;
  localHour: number;
  /**
   * The log has other members: no check-in. Its spending is everyone's, so a light day
   * isn't the person's to be praised for, and an empty one doesn't mean they spent
   * nothing (their own log asks about no-spend days).
   */
  shared?: boolean;
  /** The person spent in another of their logs today (see daySpending). */
  spentElsewhere?: boolean;
}): CheckIn | null => {
  if (shared || localHour < CHECK_IN_FROM_HOUR) return null;
  const spending = daySpending(today, everydayMonths({ current, previous }, categories), {
    spentElsewhere,
  });
  if (spending === "none") return "quiet";
  return spending === "light" ? "light" : null;
};

const checkInKey = (ledgerId: string) => `ML__buddy_checkin_${ledgerId}`;

// Losing the record only means the buddy might check in twice in a day.
/** Whether the buddy already checked in on this log today. */
export const checkedInToday = (ledgerId: string, today: string): boolean =>
  storage.get(checkInKey(ledgerId)) === today;

export const markCheckedIn = (ledgerId: string, today: string) => {
  storage.set(checkInKey(ledgerId), today);
};
