import { LedgerView } from "@/utils/ledger";
import {
  ledgerPeriodPath,
  Period,
  PERIOD_KINDS,
  PeriodKind,
  periodMonths,
  periodOf,
} from "@/utils/ledgerPeriods";

export const VIEW_LABELS: Record<LedgerView, string> = { entries: "entries", stats: "stats" };
export const PERIOD_LABELS: Record<PeriodKind, string> = {
  month: "monthly",
  quarter: "quarterly",
  year: "yearly",
};

export type LedgerNavLink<Id extends string> = { id: Id; label: string; to: string };

/**
 * Where the financial log's view and period choices lead: entries | stats, and the stats
 * period (a month, a quarter or a year). Quarters and years are stats-only, so from the
 * entries view picking one moves to stats. Switching period keeps your place: the quarter
 * or year around the month you're on. Shared by the sidebar and the phone's toggles.
 */
export const ledgerNavLinks = ({
  ledgerId,
  view,
  period,
  currentMonth,
}: {
  ledgerId: string;
  view: LedgerView;
  period: Period;
  currentMonth: string;
}) => {
  const anchor = periodMonths(period).includes(currentMonth)
    ? currentMonth
    : periodMonths(period)[0];
  const views: LedgerNavLink<LedgerView>[] = (["entries", "stats"] as const).map((v) => ({
    id: v,
    label: VIEW_LABELS[v],
    to: ledgerPeriodPath(ledgerId, v, period, currentMonth),
  }));
  const periods: LedgerNavLink<PeriodKind>[] = PERIOD_KINDS.map((kind) => ({
    id: kind,
    label: PERIOD_LABELS[kind],
    to:
      view === "entries" && kind === "month"
        ? ledgerPeriodPath(ledgerId, "entries", period, currentMonth)
        : ledgerPeriodPath(ledgerId, "stats", periodOf(anchor, kind), currentMonth),
  }));
  // On the entries view it's always a month.
  const activePeriod: PeriodKind = view === "stats" ? period.kind : "month";
  return { views, periods, activePeriod };
};
