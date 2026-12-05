import dayjs from "@/utils/configuredDayjs";
import { formatMonth, isValidMonthKey, monthKeyOf, shiftMonth } from "@/utils/ledger";

/**
 * Which dates a log search looks through: any time, one year ("2026"), one month
 * ("2026-11"), or a range of days, either end left open.
 */
export type SearchPeriod =
  | { kind: "all" }
  | { kind: "year"; key: string }
  | { kind: "month"; key: string }
  | { kind: "range"; from: string; to: string };

export type SearchPeriodKind = SearchPeriod["kind"];

export const SEARCH_PERIOD_KINDS: readonly SearchPeriodKind[] = ["all", "year", "month", "range"];

const YEAR_RE = /^\d{4}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const isDate = (s: string | null): s is string => !!s && DATE_RE.test(s) && dayjs(s).isValid();

/**
 * The period a search URL asks for: ?in=2026 (a year), ?in=2026-11 (a month), or ?from= and/or
 * ?to= (days). Their own names, not the entries and stats views' ?month= / ?year=, so they
 * don't steer where those views' links go. Anything else is any time.
 */
export const parseSearchPeriod = (params: URLSearchParams): SearchPeriod => {
  const inKey = params.get("in") ?? "";
  if (YEAR_RE.test(inKey)) return { kind: "year", key: inKey };
  if (isValidMonthKey(inKey)) return { kind: "month", key: inKey };
  const from = params.get("from");
  const to = params.get("to");
  if (isDate(from) || isDate(to)) {
    const range = { from: isDate(from) ? from : "", to: isDate(to) ? to : "" };
    // Typed backwards: the earlier day is still where it starts.
    return range.from && range.to && range.from > range.to
      ? { kind: "range", from: range.to, to: range.from }
      : { kind: "range", ...range };
  }
  // ?range with no days yet: picked, waiting for them.
  if (params.has("range")) return { kind: "range", from: "", to: "" };
  return { kind: "all" };
};

/** The search params for a period (any time needs none). */
export const searchPeriodParams = (period: SearchPeriod): Record<string, string> => {
  switch (period.kind) {
    case "all":
      return {};
    case "year":
    case "month":
      return { in: period.key };
    case "range": {
      const days = {
        ...(period.from ? { from: period.from } : {}),
        ...(period.to ? { to: period.to } : {}),
      };
      return Object.keys(days).length ? days : { range: "" };
    }
  }
};

/** Whether a day ("YYYY-MM-DD") falls in the period. */
export const inSearchPeriod = (date: string, period: SearchPeriod): boolean => {
  switch (period.kind) {
    case "all":
      return true;
    case "year":
      return date.startsWith(`${period.key}-`);
    case "month":
      return monthKeyOf(date) === period.key;
    case "range":
      return (!period.from || date >= period.from) && (!period.to || date <= period.to);
  }
};

/**
 * The period of `kind` to switch to, keeping your place: a month's year, a year's month
 * (today's while it's the current year, else its December), a year or month as a range
 * of its days. From any time, the year or month around today, and an open range.
 */
export const switchSearchPeriod = (
  period: SearchPeriod,
  kind: SearchPeriodKind,
  today: string,
): SearchPeriod => {
  const todayMonth = monthKeyOf(today);
  // The month the current choice is about.
  const month =
    period.kind === "month"
      ? period.key
      : period.kind === "year"
        ? period.key === today.slice(0, 4)
          ? todayMonth
          : `${period.key}-12`
        : period.kind === "range" && (period.to || period.from)
          ? monthKeyOf(period.to || period.from)
          : todayMonth;
  switch (kind) {
    case "all":
      return { kind };
    case "year":
      return { kind, key: month.slice(0, 4) };
    case "month":
      return { kind, key: month };
    case "range":
      if (period.kind === "year")
        return { kind, from: `${period.key}-01-01`, to: `${period.key}-12-31` };
      if (period.kind === "month") {
        const first = dayjs(`${period.key}-01`);
        return {
          kind,
          from: first.format("YYYY-MM-DD"),
          to: first.endOf("month").format("YYYY-MM-DD"),
        };
      }
      return period.kind === "range" ? period : { kind, from: "", to: "" };
  }
};

/** A year or month moved back or on by `delta` of itself. */
export const shiftSearchPeriod = (
  period: Extract<SearchPeriod, { kind: "year" | "month" }>,
  delta: number,
): SearchPeriod =>
  period.kind === "year"
    ? { kind: "year", key: String(Number(period.key) + delta) }
    : { kind: "month", key: shiftMonth(period.key, delta) };

/** "2026", "Nov 2026". */
export const formatSearchPeriod = (
  period: Extract<SearchPeriod, { kind: "year" | "month" }>,
): string => (period.kind === "year" ? period.key : formatMonth(period.key));
