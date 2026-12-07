import dayjs from "@/utils/configuredDayjs";
import { Currency } from "@/types/user";
import { CurrencyAmounts, LedgerMonth } from "@/types/ledger";
import { monthKeyOf } from "@/utils/ledger";
import { storage } from "@/platform";

/** The buddy checks in on its own from 17:00 in the viewer's timezone. */
export const CHECK_IN_FROM_HOUR = 17;
/** "Recent" spending: the days before today that today is measured against. */
export const CHECK_IN_WINDOW_DAYS = 14;
/** Days with spending needed in that window before a day can count as light. */
export const CHECK_IN_MIN_LOGGED_DAYS = 5;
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
 * - none: nothing logged.
 * - unknown: something logged, but too little history to compare with.
 * - light / usual / heavy: against the spending days in the 14 before it.
 */
export type DaySpending = "none" | "unknown" | "light" | "usual" | "heavy";

type MonthDocs = {
  current?: Pick<LedgerMonth, "month" | "byDay"> | null;
  previous?: Pick<LedgerMonth, "month" | "byDay"> | null;
};

/** One day's spending, from whichever of the two month docs holds it. */
export const dayAmounts = (date: string, { current, previous }: MonthDocs): CurrencyAmounts => {
  const month = monthKeyOf(date);
  const doc = current?.month === month ? current : previous?.month === month ? previous : null;
  return doc?.byDay?.[date.slice(8, 10)] ?? {};
};

const spentIn = (amounts: CurrencyAmounts): Currency[] =>
  (Object.keys(amounts) as Currency[]).filter((c) => (amounts[c] ?? 0) > 0);

/**
 * How `date` compares with the 14 days before it. Spending is the whole log's, so this is
 * only used in logs with one member (buddyMood leaves it out of shared logs). Only the current and previous month docs are read, so for a date early in
 * the month the window may reach past them (those days count as unlogged).
 */
export const daySpending = (date: string, docs: MonthDocs): DaySpending => {
  const todays = dayAmounts(date, docs);
  const spentToday = spentIn(todays);
  if (!spentToday.length) return "none";

  const sums: CurrencyAmounts = {};
  const spendDays: Partial<Record<Currency, number>> = {};
  let loggedDays = 0;
  for (let back = 1; back <= CHECK_IN_WINDOW_DAYS; back++) {
    const amounts = dayAmounts(dayjs(date).subtract(back, "day").format("YYYY-MM-DD"), docs);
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
  const light = spentToday.every((c) => {
    const t = typical(c);
    return t !== null && todays[c]! <= t * LIGHT_DAY_RATIO;
  });
  return light ? "light" : "usual";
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
  shared = false,
}: MonthDocs & {
  /** "YYYY-MM-DD" in the viewer's timezone. */
  today: string;
  localHour: number;
  /**
   * The log has other members: no check-in. Its spending is everyone's, so a light day
   * isn't the person's to be praised for, and an empty one doesn't mean they spent
   * nothing (their own log asks about no-spend days).
   */
  shared?: boolean;
}): CheckIn | null => {
  if (shared || localHour < CHECK_IN_FROM_HOUR) return null;
  const spending = daySpending(today, { current, previous });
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
