import { ReactNode, useState } from "react";
import { LoadingDots } from "@/components/LoadingDots";
import { useLocation } from "react-router-dom";
import cx from "classnames";

import { Currency } from "@/types/user";
import { CurrencyAmounts, Ledger } from "@/types/ledger";
import { useLedgerMonths } from "@/hooks/useLedgerMonths";
import { useBudgetSnapshots } from "@/hooks/useBudgetSnapshots";
import { formatMonth, monthKeyOf } from "@/utils/ledger";
import { formatAmount } from "@/utils/ledgerEntries";
import { hasAnyBudget } from "@/utils/ledgerCategories";
import { formatPeriod, Period, periodMonths, shiftPeriod } from "@/utils/ledgerPeriods";
import {
  categoryBarSegments,
  categoryBudgetRows,
  categoryShares,
  monthlySeries,
} from "@/utils/ledgerStats";
import {
  aggregatePeriod,
  busiestMonth,
  monthsSoFar,
  PeriodBudget,
  periodBudget,
  periodCurrencies,
  periodElapsedShare,
  vsPreviousPeriod,
} from "@/utils/periodStats";

import Icon from "@/components/Icon";
import RowButton from "@/components/RowButton";
import SectionLabel from "@/components/SectionLabel";
import Segmented from "@/components/Segmented";
import StatsInsights from "./StatsInsights";
import StatsSummary from "./StatsSummary";
import SpendingChart from "@/features/moneylog/components/LogsSummary/SpendingChart";
import Totals from "./Totals";
import ShareActions from "./ShareActions";
import { CategorySection } from "./LedgerStats";
import { useSublogLinks } from "@/features/ledger/sublogs/useSublogLinks";
import FixedCostsSwitch from "./FixedCostsSwitch";
import {
  useStatsReviewYear,
  YearReviewLink,
  YearReviewNotice,
} from "@/features/yearReview/YearReviewEntry";
import { useChartFixed } from "./useChartFixed";
import PaymentsSwitch from "./PaymentsSwitch";
import { useChartPayments } from "./useChartPayments";
import { PAYMENTS_CATEGORY } from "@/utils/ledger";
import { chartHiddenIds, fixedIdsOf, totalsWithoutFixed } from "@/utils/fixedCosts";

const pct = (share: number) => `${Math.round(share * 100)}%`;

type PeriodStatsProps = {
  ledger: Ledger;
  period: Period;
  today: string;
  onEditBudget: () => void;
  /** The period stepper and the buddy (phones), from the shell, for the summary. */
  periodNav: ReactNode;
  buddy: ReactNode;
  /** The aside on medium and wide screens: insights go there, open. */
  aside: HTMLElement | null;
  /** The buddy's share buttons, for the year in review's (LedgerShellContext). */
  shareActions: HTMLElement | null;
  onManageCategories?: () => void;
};

/**
 * Stats for a quarter or a year, added up from the derived month docs: totals, budget
 * kept month by month (each month judged by the budgets it had), categories and a
 * month-by-month chart. There's no live entry query here, so a year costs at most
 * 24 small month docs (this period and the last). Keyed by period by its parent, so a
 * currency picked in one period doesn't carry over.
 */
export const PeriodStats = ({
  ledger,
  period,
  today,
  onEditBudget,
  periodNav,
  buddy,
  aside,
  shareActions,
  onManageCategories,
}: PeriodStatsProps) => {
  const months = periodMonths(period);
  const previousMonths = periodMonths(shiftPeriod(period, -1));
  const currentMonth = monthKeyOf(today);
  const label = formatPeriod(period);
  const previousLabel = period.kind === "year" ? "last year" : "last quarter";

  const { byMonth, isLoading: monthsLoading } = useLedgerMonths({
    ledgerId: ledger.id,
    from: previousMonths[0],
    to: months[months.length - 1],
  });
  const { snapshots, isLoading: snapshotsLoading } = useBudgetSnapshots({
    ledgerId: ledger.id,
    from: months[0],
  });

  // Linked categories open the sublog's stats for the same period (same ?quarter= / ?year=).
  const sublogLinks = useSublogLinks(ledger.categories ?? []);
  const { search } = useLocation();
  const sublogs = new Map(
    [...sublogLinks].map(([id, childId]) => [id, childId ? `/l/${childId}/stats${search}` : null]),
  );
  const [picked, setPicked] = useState<Currency | null>(null);
  const [fixedShown, setFixedShown] = useChartFixed();
  const [paymentsShown, setPaymentsShown] = useChartPayments();
  const currencies = periodCurrencies(months, byMonth);
  const currency: Currency =
    picked && currencies.includes(picked) ? picked : (currencies[0] ?? ledger.defaultCurrency);

  // The stepper stays put while the period's months load.
  // The year in review: this period's year, or the one just out (statsReviewYear).
  const reviewYear = useStatsReviewYear(Number(months[months.length - 1].slice(0, 4)));
  const summary = (amount: ReactNode) => (
    <StatsSummary label={label} periodNav={periodNav} amount={amount} buddy={buddy} />
  );

  if (monthsLoading || snapshotsLoading)
    return (
      <section className="LedgerStats" aria-label={`${label} stats`}>
        {summary(<LoadingDots />)}
      </section>
    );

  const agg = aggregatePeriod(months, byMonth);
  const hasEntries = Object.values(agg.totals).some((n) => (n ?? 0) > 0);
  const standing = ledger.categories ?? [];
  const budget = periodBudget({
    months,
    currentMonth,
    byMonth,
    categories: standing,
    totals: ledger.monthlyBudget,
    snapshots,
    currency,
  });
  const categories = budget?.categories ?? standing;
  const catShares = categoryShares(agg, currency, categories);
  const catRows = categoryBudgetRows(agg, currency, categories);

  // The month-by-month graph can leave fixed costs out, and loans and paybacks.
  const fixed = fixedIdsOf(categories);
  const hidden = chartHiddenIds(fixed, fixedShown, paymentsShown);
  const hasPayments = months.some((m) => !!byMonth[m]?.byCategory?.[PAYMENTS_CATEGORY]);
  const hasOneOffs = months.some((m) => !!byMonth[m]?.oneOffByCategory);
  const hasFixed = fixed.size > 0 || months.some((m) => !!byMonth[m]?.sublogFixedByCategory);
  const totalsByMonth: Record<string, CurrencyAmounts | undefined> = {};
  for (const m of months) {
    totalsByMonth[m] = totalsWithoutFixed(byMonth[m], hidden);
  }

  const insights: string[] = [];
  if (catShares[0]) {
    insights.push(
      `Most spent on ${catShares[0].name} (${pct(catShares[0].share)} of ${currency}).`,
    );
  }
  const busiest = busiestMonth(months, byMonth, currency);
  const spentMonths = monthsSoFar(months, currentMonth).filter(
    (m) => (byMonth[m]?.totals?.[currency] ?? 0) > 0,
  );
  if (busiest && spentMonths.length > 1) {
    const average = (agg.totals[currency] ?? 0) / spentMonths.length;
    insights.push(
      `Biggest month: ${formatMonth(busiest.month)} (${formatAmount(busiest.amount, currency)}). About ${formatAmount(average, currency)} a month on average.`,
    );
  }
  const vs = vsPreviousPeriod({ months, previousMonths, currentMonth, byMonth, currency });
  if (vs && vs.change !== null) {
    const change = Math.round(Math.abs(vs.change) * 100);
    const when = monthsSoFar(months, currentMonth).length < months.length ? " at this point" : "";
    insights.push(
      change === 0
        ? `Same as ${previousLabel}${when} (${formatAmount(vs.previous, currency)}).`
        : `${change}% ${vs.change > 0 ? "more" : "less"} than ${previousLabel}${when} (${formatAmount(vs.previous, currency)}).`,
    );
  }

  return (
    <section className="LedgerStats" aria-label={`${label} stats`}>
      {summary(
        hasEntries ? (
          <Totals totals={agg.totals} />
        ) : (
          <span className="LedgerSummary__nothing">Nothing spent yet</span>
        ),
      )}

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

      {!hasEntries ? (
        <p className="Ledger__empty">Nothing logged in {label} yet.</p>
      ) : (
        <>
          {budget ? (
            <PeriodBudgetSection budget={budget} currency={currency} onEdit={onEditBudget} />
          ) : (
            <section className="LedgerStats__section" aria-label="Budget">
              <SectionLabel>budget</SectionLabel>
              <p className="LedgerStats__noBudget">
                <Icon type="wallet" size={20} />
                <span>
                  {hasAnyBudget(standing, ledger.monthlyBudget)
                    ? `No ${currency} budget in ${label}.`
                    : "No monthly budget yet. Set one to see how each month measures up."}
                </span>
              </p>
              <div className="LedgerStats__actions">
                <RowButton onClick={onEditBudget}>
                  {hasAnyBudget(standing, ledger.monthlyBudget) ? "edit budgets" : "set a budget"}
                </RowButton>
              </div>
            </section>
          )}

          <StatsInsights items={insights} aside={aside} />

          {(hasFixed || hasOneOffs) && (
            <FixedCostsSwitch
              checked={fixedShown}
              onChange={setFixedShown}
              fixed={hasFixed}
              oneOffs={hasOneOffs}
            />
          )}
          {hasPayments && <PaymentsSwitch checked={paymentsShown} onChange={setPaymentsShown} />}

          <section className="LedgerStats__section" aria-label="Month by month">
            <SectionLabel count={<span className="keep-case">{currency}</span>}>
              month by month
            </SectionLabel>
            <SpendingChart
              series={monthlySeries(months, totalsByMonth, currency)}
              mode="bars"
              currency={currency}
              barRadius={0}
              axisFormat="month"
            />
          </section>

          <CategorySection
            rows={catRows}
            currency={currency}
            categories={categories}
            segmentOf={categoryBarSegments(catShares, categories).segmentOf}
            sublogs={sublogs}
            elapsedShare={periodElapsedShare(months, today)}
            onManage={onManageCategories}
            note={
              budget &&
              "Budgets add up each month's budget so far; categories without one show their share of spending."
            }
          />
        </>
      )}

      <ShareActions target={shareActions}>
        <YearReviewLink year={reviewYear} from="stats" />
      </ShareActions>
    </section>
  );
};

const PeriodBudgetSection = ({
  budget,
  currency,
  onEdit,
}: {
  budget: PeriodBudget;
  currency: Currency;
  onEdit: () => void;
}) => {
  const lines: string[] = [];
  lines.push(
    budget.over
      ? `Over budget by ${formatAmount(budget.spent - budget.budget, currency)}.`
      : `${formatAmount(budget.budget - budget.spent, currency)} under budget.`,
  );
  if (budget.finished > 0) {
    lines.push(
      `${budget.within} of ${budget.finished} finished month${budget.finished === 1 ? "" : "s"} within budget.`,
    );
  }
  const overMonths = budget.months.filter((m) => m.over).map((m) => formatMonth(m.month));
  if (overMonths.length > 0 && overMonths.length < budget.months.length) {
    lines.push(`Over in ${overMonths.join(", ")}.`);
  }
  return (
    <section
      className={cx("LedgerStats__section LedgerStats__budget", {
        "LedgerStats__budget--over": budget.over,
      })}
      aria-label="Budget"
    >
      <SectionLabel
        count={<span className="keep-case">{currency}</span>}
        aside={<SectionLabel.Action onClick={onEdit}>edit</SectionLabel.Action>}
      >
        budget
      </SectionLabel>
      <div className="LedgerStats__budget__meter">
        <span
          className={cx("Meter__track Meter__track--budget LedgerStats__budget__track", {
            "Meter__track--over": budget.over,
          })}
          role="meter"
          aria-label={`${currency} budget used`}
          aria-valuemin={0}
          aria-valuemax={budget.budget}
          aria-valuenow={budget.spent}
        >
          <span className="Meter__fill" style={{ width: pct(Math.min(budget.used, 1)) }} />
        </span>
        <strong>
          {formatAmount(budget.spent, currency)} / {formatAmount(budget.budget, currency)} (
          {pct(budget.used)})
        </strong>
      </div>
      <ul className="LedgerStats__lines">
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      <p className="LedgerStats__note">
        Each month counts against the {currency} budgets it had, for the months so far.
      </p>
    </section>
  );
};

export default PeriodStats;
