import dayjs from "@/utils/configuredDayjs";
import {
  formatMonth,
  isValidMonthKey,
  ledgerViewBase,
  LedgerView,
  monthKeyOf,
  shiftMonth,
} from "@/utils/ledger";
import { formatShortDate } from "@/utils/dateFormat";

/**
 * Stats periods for a financial log: a week (keyed by its Monday, "2026-11-23"), a month
 * ("2026-11"), a quarter ("2026-Q4") or a year ("2026"). The entries view is always
 * monthly; the others are stats-only. Quarters are no longer offered (week | month | year
 * since the 2026-11 audit), but a ?quarter= link still opens one.
 */
export type PeriodKind = "week" | "month" | "quarter" | "year";
export type Period = { kind: PeriodKind; key: string };

/** The periods the stats view offers. */
export const PERIOD_KINDS: readonly PeriodKind[] = ["week", "month", "year"];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** The Monday of the week a day ("YYYY-MM-DD") falls in. Weeks run Monday to Sunday. */
export const weekStart = (date: string): string => {
  const d = dayjs(date);
  return d.subtract((d.day() + 6) % 7, "day").format("YYYY-MM-DD");
};

/** A week's seven days, Monday first. */
export const weekDays = (period: Period): string[] =>
  Array.from({ length: 7 }, (_, i) => dayjs(period.key).add(i, "day").format("YYYY-MM-DD"));

/** The first day of a period ("YYYY-MM-DD"). */
const firstDay = (period: Period): string =>
  period.kind === "week" ? period.key : `${periodMonths(period)[0]}-01`;

const QUARTER_RE = /^(\d{4})-Q([1-4])$/;
const YEAR_RE = /^\d{4}$/;

export const isValidPeriod = ({ kind, key }: Period): boolean =>
  kind === "week"
    ? DATE_RE.test(key) && dayjs(key).isValid() && weekStart(key) === key
    : kind === "month"
      ? isValidMonthKey(key)
      : kind === "quarter"
        ? QUARTER_RE.test(key)
        : YEAR_RE.test(key);

/**
 * The period of a kind that contains a month ("YYYY-MM") or day ("YYYY-MM-DD"). A week
 * needs a day; given a month, it's the week the month starts in.
 */
export const periodOf = (monthOrDate: string, kind: PeriodKind): Period => {
  if (kind === "week") {
    const day = monthOrDate.length === 7 ? `${monthOrDate}-01` : monthOrDate;
    return { kind, key: weekStart(day) };
  }
  const month = monthKeyOf(monthOrDate);
  const year = month.slice(0, 4);
  if (kind === "year") return { kind, key: year };
  if (kind === "quarter") {
    return { kind, key: `${year}-Q${Math.ceil(Number(month.slice(5, 7)) / 3)}` };
  }
  return { kind, key: month };
};

/** The period's months, oldest first. */
export const periodMonths = ({ kind, key }: Period): string[] => {
  if (kind === "week") {
    return [...new Set(weekDays({ kind, key }).map(monthKeyOf))];
  }
  if (kind === "month") return [key];
  const year = key.slice(0, 4);
  const first =
    kind === "quarter"
      ? `${year}-${String((Number(key.slice(-1)) - 1) * 3 + 1).padStart(2, "0")}`
      : `${year}-01`;
  const count = kind === "quarter" ? 3 : 12;
  return Array.from({ length: count }, (_, i) => shiftMonth(first, i));
};

const MONTHS_IN: Record<Exclude<PeriodKind, "week">, number> = { month: 1, quarter: 3, year: 12 };

/** Shift a period by `delta` of its own kind. */
export const shiftPeriod = (period: Period, delta: number): Period =>
  period.kind === "week"
    ? {
        kind: "week",
        key: dayjs(period.key)
          .add(delta * 7, "day")
          .format("YYYY-MM-DD"),
      }
    : periodOf(shiftMonth(periodMonths(period)[0], delta * MONTHS_IN[period.kind]), period.kind);

export const formatPeriod = ({ kind, key }: Period): string => {
  if (kind === "week") {
    const start = dayjs(key);
    return `${formatShortDate(start)} – ${formatShortDate(start.add(6, "day"))}`;
  }
  if (kind === "month") return formatMonth(key);
  if (kind === "quarter") return `Q${key.slice(-1)} ${key.slice(0, 4)}`;
  return key;
};

/** "this week" / "this month" / "this quarter" / "this year". */
export const currentPeriodLabel = (kind: PeriodKind): string => `this ${kind}`;

export const samePeriod = (a: Period, b: Period): boolean => a.kind === b.kind && a.key === b.key;

/**
 * The month of a period to show on the monthly entries view: the current month while the
 * period is under way, otherwise its last month (or its first, if it's still to come).
 */
export const monthWithin = (period: Period, currentMonth: string): string => {
  const months = periodMonths(period);
  if (months.includes(currentMonth)) return currentMonth;
  return months[0] > currentMonth ? months[0] : months[months.length - 1];
};

/**
 * The period a page's search params ask for. ?week=, ?quarter= and ?year= are honoured on the
 * stats view only; the entries view always shows a month (and so does search, which keeps
 * one only for the views it links back to).
 */
export const parsePeriod = (
  params: URLSearchParams,
  currentMonth: string,
  view: LedgerView = "stats",
): Period => {
  const asked: Period[] = [
    { kind: "week", key: params.get("week") ?? "" },
    { kind: "quarter", key: params.get("quarter") ?? "" },
    { kind: "year", key: params.get("year") ?? "" },
    { kind: "month", key: params.get("month") ?? "" },
  ];
  const period = asked.find(isValidPeriod) ?? { kind: "month", key: currentMonth };
  if (view !== "stats" && period.kind !== "month") {
    return { kind: "month", key: monthWithin(period, currentMonth) };
  }
  return period;
};

/** Search params for a period. The current month needs none. */
export const periodSearchParams = (period: Period, currentMonth: string): Record<string, string> =>
  period.kind === "month" && period.key === currentMonth ? {} : { [period.kind]: period.key };

/**
 * Path for a ledger view at a period (entries views fall back to a month within it). Search
 * covers every month, so its path has no period.
 */
export const ledgerPeriodPath = (
  ledgerId: string,
  view: LedgerView,
  period: Period,
  currentMonth: string,
): string => {
  const base = ledgerViewBase(ledgerId, view);
  // Search covers every month, balances all of them at once: neither keeps a period.
  if (view === "search" || view === "balances") return base;
  const shown: Period =
    view === "entries" && period.kind !== "month"
      ? { kind: "month", key: monthWithin(period, currentMonth) }
      : period;
  const search = new URLSearchParams(periodSearchParams(shown, currentMonth)).toString();
  return search ? `${base}?${search}` : base;
};

/**
 * The period of `kind` to switch to from `period`, keeping your place: the one around
 * today while `period` includes it, else the one around the period's first day.
 */
export const switchPeriod = (period: Period, kind: PeriodKind, today: string): Period => {
  const days = period.kind === "week" ? weekDays(period) : null;
  const includesToday = days
    ? days.includes(today)
    : periodMonths(period).includes(monthKeyOf(today));
  return periodOf(includesToday ? today : firstDay(period), kind);
};
