import { ReactNode, useMemo, useState } from "react";

import { LoadingDots } from "@/components/LoadingDots";
import SectionLabel from "@/components/SectionLabel";
import Segmented from "@/components/Segmented";
import { useGetLedgerEntries } from "@/hooks/useGetLedgerEntries";
import { useLedgerMonths } from "@/hooks/useLedgerMonths";
import { useLedgerRollups } from "@/hooks/useLedgerRollups";
import { Ledger, LedgerCategory } from "@/types/ledger";
import { Currency } from "@/types/user";
import { formatAmount } from "@/utils/ledgerEntries";
import { formatPeriod, Period, periodMonths, shiftPeriod, weekDays } from "@/utils/ledgerPeriods";
import {
  categoryBarSegments,
  categoryBudgetRows,
  categoryShares,
  memberShares,
} from "@/utils/ledgerStats";
import { currenciesInMonth, hasSpending, memberNames } from "@/utils/sublogs";
import { aggregateWeek, weekendShare, weekSeries, weekTotalFromMonths } from "@/utils/weekStats";
import { useSublogLinks } from "@/features/ledger/sublogs/useSublogLinks";
import SpendingChart from "@/features/moneylog/components/LogsSummary/SpendingChart";
import { CategorySection, ShareRows } from "./LedgerStats";
import StatsInsights from "./StatsInsights";
import FixedCostsSwitch from "./FixedCostsSwitch";
import { useChartFixed } from "./useChartFixed";
import PaymentsSwitch from "./PaymentsSwitch";
import { useChartPayments } from "./useChartPayments";
import { isOneOff, isPayment } from "../../../../functions/src/ledgerAggregate";
import { chartHiddenIds, fixedIdsOf, rollupsWithoutFixed, withoutFixed } from "@/utils/fixedCosts";
import StatsSummary from "./StatsSummary";
import Totals from "./Totals";
import ShareActions from "./ShareActions";
import {
  useStatsReviewYear,
  YearReviewLink,
  YearReviewNotice,
} from "@/features/yearReview/YearReviewEntry";

type WeekStatsProps = {
  ledger: Ledger;
  period: Period;
  today: string;
  periodNav: ReactNode;
  buddy: ReactNode;
  aside: HTMLElement | null;
  /** The buddy's share buttons, for the year in review's (LedgerShellContext). */
  shareActions: HTMLElement | null;
  onManageCategories?: () => void;
};

const pct = (share: number) => `${Math.round(share * 100)}%`;

/** Budgets are set by the month, so a week's categories show their share only. */
const withoutBudgets = (categories: ReadonlyArray<LedgerCategory>): LedgerCategory[] =>
  categories.map(({ budget: _budget, ...c }) => c);

/**
 * Stats for one week, Monday to Sunday (2026-11 audit: week | month | year). Built live
 * from the entries of the one or two months the week touches, plus their sublog
 * roll-ups; last week's total comes from the month summaries. Budgets are monthly, so
 * there's no budget section: categories show their share of the week.
 */
export const WeekStats = ({
  ledger,
  period,
  today,
  periodNav,
  buddy,
  aside,
  shareActions,
  onManageCategories,
}: WeekStatsProps) => {
  const days = useMemo(() => weekDays({ kind: "week", key: period.key }), [period.key]);
  const [first, second] = periodMonths(period);
  const label = formatPeriod(period);
  // A week across new year belongs to the year it ends in (statsReviewYear).
  const reviewYear = useStatsReviewYear(Number(days[days.length - 1].slice(0, 4)));

  const firstEntries = useGetLedgerEntries({ ledgerId: ledger.id, month: first });
  const secondEntries = useGetLedgerEntries({
    ledgerId: second ? ledger.id : undefined,
    month: second ?? first,
  });
  const firstRollups = useLedgerRollups({ ledger, month: first });
  const secondRollups = useLedgerRollups({ ledger, month: second ?? first });

  const lastWeek = weekDays(shiftPeriod(period, -1));
  const { byMonth, isLoading: monthsLoading } = useLedgerMonths({
    ledgerId: ledger.id,
    from: lastWeek[0].slice(0, 7),
    to: lastWeek[6].slice(0, 7),
  });

  const isLoading =
    firstEntries.isLoading ||
    (!!second && secondEntries.isLoading) ||
    firstRollups.isLoading ||
    (!!second && secondRollups.isLoading);

  const entries = useMemo(
    () =>
      [...firstEntries.entries, ...(second ? secondEntries.entries : [])].filter((e) =>
        days.includes(e.date),
      ),
    [firstEntries.entries, secondEntries.entries, second, days],
  );
  const rollups = useMemo(
    () => [...firstRollups.rollups, ...(second ? secondRollups.rollups : [])],
    [firstRollups.rollups, secondRollups.rollups, second],
  );
  const agg = useMemo(() => aggregateWeek(days, entries, rollups), [days, entries, rollups]);

  const [picked, setPicked] = useState<Currency | null>(null);
  const [chartMode, setChartMode] = useState<"bars" | "cumulative">("bars");
  const [fixedShown, setFixedShown] = useChartFixed();
  const [paymentsShown, setPaymentsShown] = useChartPayments();
  const currencies = currenciesInMonth(entries, []);
  const currency: Currency =
    picked && currencies.includes(picked) ? picked : (currencies[0] ?? ledger.defaultCurrency);

  const categories = withoutBudgets(ledger.categories ?? []);
  const sublogs = useSublogLinks(categories);
  const catShares = categoryShares(agg, currency, categories);
  const catRows = categoryBudgetRows(agg, currency, categories);
  const hasEntries = hasSpending(agg);
  // The graphs (day by day, by person) can leave fixed costs out, and loans and paybacks.
  const fixed = fixedIdsOf(categories);
  const hasPayments = entries.some(isPayment);
  const hasOneOffs = entries.some(isOneOff);
  const hasFixed = fixed.size > 0 || !!agg.sublogFixedByCategory;
  const hidden = chartHiddenIds(fixed, fixedShown, paymentsShown);
  const chartAgg = !hidden.size
    ? agg
    : aggregateWeek(days, withoutFixed(entries, hidden), rollupsWithoutFixed(rollups, hidden));
  const isShared = (ledger.memberUids?.length ?? 0) > 1;
  const people = isShared ? memberShares(chartAgg, currency, memberNames(entries, rollups)) : [];

  const total = agg.totals[currency] ?? 0;
  const previous = monthsLoading ? 0 : weekTotalFromMonths(lastWeek, byMonth, currency);
  const insights: string[] = [];
  if (catShares[0]) {
    insights.push(
      `Most spent on ${catShares[0].name} (${pct(catShares[0].share)} of ${currency}).`,
    );
  }
  if (previous > 0) {
    const change = Math.round(Math.abs((total - previous) / previous) * 100);
    insights.push(
      change === 0
        ? `Same as last week (${formatAmount(previous, currency)}).`
        : `${change}% ${total > previous ? "more" : "less"} than last week (${formatAmount(previous, currency)}).`,
    );
  }
  const weekends = weekendShare(days, agg.byDay, currency, today);
  if (weekends !== null) insights.push(`Weekends took ${pct(weekends)} of the week.`);

  return (
    <section className="LedgerStats" aria-label={`${label} stats`}>
      <StatsSummary
        label={label}
        periodNav={periodNav}
        buddy={buddy}
        amount={
          isLoading ? (
            <LoadingDots />
          ) : hasEntries ? (
            <Totals totals={agg.totals} />
          ) : (
            <span className="LedgerSummary__nothing">Nothing spent yet</span>
          )
        }
        compare={previous > 0 && `${formatAmount(previous, currency)} last week`}
      />

      <YearReviewNotice year={reviewYear} from="stats" />

      {currencies.length > 1 && (
        <Segmented
          weight="sub"
          aria-label="Currency"
          value={currency}
          options={currencies.map((c) => ({ id: c, label: c }))}
          onChange={setPicked}
          className="LedgerStats__currency"
        />
      )}

      {isLoading ? null : !hasEntries ? (
        <p className="Ledger__empty">Nothing logged in {label} yet.</p>
      ) : (
        <>
          <StatsInsights items={insights} aside={aside} />

          <CategorySection
            rows={catRows}
            currency={currency}
            categories={categories}
            segmentOf={categoryBarSegments(catShares, categories).segmentOf}
            sublogs={sublogs}
            elapsedShare={0}
            onManage={onManageCategories}
          />

          {(hasFixed || hasOneOffs) && (
            <FixedCostsSwitch
              checked={fixedShown}
              onChange={setFixedShown}
              fixed={hasFixed}
              oneOffs={hasOneOffs}
            />
          )}
          {hasPayments && <PaymentsSwitch checked={paymentsShown} onChange={setPaymentsShown} />}

          <section className="LedgerStats__section" aria-label="Day by day">
            <SectionLabel
              count={<span className="keep-case">{currency}</span>}
              aside={
                <Segmented
                  weight="sub"
                  aria-label="Graph type"
                  value={chartMode}
                  options={[
                    { id: "bars", label: "daily" },
                    { id: "cumulative", label: "running total" },
                  ]}
                  onChange={setChartMode}
                />
              }
            >
              day by day
            </SectionLabel>
            <SpendingChart
              series={weekSeries(days, chartAgg.byDay, currency, today)}
              mode={chartMode}
              currency={currency}
              barRadius={0}
              weekdays
            />
          </section>

          {isShared && people.length > 0 && (
            <section className="LedgerStats__section" aria-label="By person">
              <SectionLabel count={<span className="keep-case">{currency}</span>}>
                by person
              </SectionLabel>
              <ShareRows rows={people} currency={currency} label="Spending by person" />
            </section>
          )}
        </>
      )}

      <ShareActions target={shareActions}>
        <YearReviewLink year={reviewYear} from="stats" />
      </ShareActions>
    </section>
  );
};

export default WeekStats;
