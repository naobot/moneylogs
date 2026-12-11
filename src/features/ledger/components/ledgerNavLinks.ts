import { LedgerView } from "@/utils/ledger";
import {
  ledgerPeriodPath,
  Period,
  PERIOD_KINDS,
  PeriodKind,
  switchPeriod,
} from "@/utils/ledgerPeriods";

export const VIEW_LABELS: Record<LedgerView, string> = {
  entries: "entries",
  stats: "stats",
  search: "search",
  balances: "balances",
};
export const PERIOD_LABELS: Record<PeriodKind, string> = {
  week: "week",
  month: "month",
  quarter: "quarter",
  year: "year",
};

export type LedgerNavLink<Id extends string> = { id: Id; label: string; to: string };

/**
 * Where the financial log's view and period choices lead: entries | stats | search (|
 * balances, in a log that splits costs), and the
 * stats period (a week, a month or a year). Weeks and years are stats-only, so from the
 * entries or search view picking one moves to stats (a month, to entries). Switching period keeps your place: the week or year
 * around today while you're in it, else around where you are. Shared by the sidebar and
 * the phone's toggles.
 */
export const ledgerNavLinks = ({
  ledgerId,
  view,
  period,
  currentMonth,
  today,
  balances = false,
}: {
  ledgerId: string;
  view: LedgerView;
  period: Period;
  currentMonth: string;
  /** YYYY-MM-DD, to find this week. */
  today: string;
  /** Offer the balances view (a log that splits costs, while it's on). */
  balances?: boolean;
}) => {
  const shown: LedgerView[] = [
    "entries",
    "stats",
    "search",
    ...(balances ? ["balances" as const] : []),
  ];
  const views: LedgerNavLink<LedgerView>[] = shown.map((v) => ({
    id: v,
    label: VIEW_LABELS[v],
    to: ledgerPeriodPath(ledgerId, v, period, currentMonth),
  }));
  const periods: LedgerNavLink<PeriodKind>[] = PERIOD_KINDS.map((kind) => ({
    id: kind,
    label: PERIOD_LABELS[kind],
    to:
      view !== "stats" && kind === "month"
        ? ledgerPeriodPath(ledgerId, "entries", period, currentMonth)
        : ledgerPeriodPath(ledgerId, "stats", switchPeriod(period, kind, today), currentMonth),
  }));
  // On the entries view it's always a month; search covers them all, so none is picked.
  const activePeriod: PeriodKind | null =
    view === "stats" ? period.kind : view === "entries" ? "month" : null;
  return { views, periods, activePeriod };
};
