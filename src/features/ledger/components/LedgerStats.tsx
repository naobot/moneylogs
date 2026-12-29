import { ReactNode, useMemo, useState } from "react";
import dayjs from "@/utils/configuredDayjs";
import { LoadingDots } from "@/components/LoadingDots";
import { useStatsCurrency } from "./useStatsCurrency";
import BudgetMeter from "@/components/Meter";
import cx from "classnames";

import { Currency } from "@/types/user";
import { CurrencyAmounts, Ledger, LedgerCategory, LedgerEntry, LedgerRollup } from "@/types/ledger";
import { useLedgerMonths } from "@/hooks/useLedgerMonths";
import { useBudgetSnapshots } from "@/hooks/useBudgetSnapshots";
import { categoriesForMonth, totalsForMonth } from "@/utils/budgetHistory";
import { formatMonth, monthKeyOf, shiftMonth, trailingMonths } from "@/utils/ledger";
import { formatAmount } from "@/utils/ledgerEntries";
import { hasAnyBudget } from "@/utils/ledgerCategories";
import { canEditTotal } from "@/utils/monthlyBudget";
import {
  BudgetMeterSegment,
  budgetMeterSegments,
  BudgetRow,
  BudgetSummary,
  budgetSummary,
  buildInsights,
  categoryBudgetRows,
  BarSegment,
  categoryBarSegments,
  categoryShares,
  CategorySort,
  dailySeries,
  memberShares,
  monthElapsedShare,
  monthlySeries,
  Share,
  SortedCategoryRow,
  sortCategoryRows,
} from "@/utils/ledgerStats";
import { hasSpending, memberNames, mergeMonth, sublogPaths, SublogPaths } from "@/utils/sublogs";
import { track } from "@/utils/analytics";
import { storage } from "@/platform";

import Icon from "@/components/Icon";
import Segmented from "@/components/Segmented";
import SectionLabel from "@/components/SectionLabel";
import RowButton from "@/components/RowButton";
import SpendingChart from "@/features/moneylog/components/LogsSummary/SpendingChart";
import { SublogMark, SublogName } from "@/features/ledger/sublogs/SublogName";
import { useSublogLinks } from "@/features/ledger/sublogs/useSublogLinks";
import { monthName } from "@/features/ledger/buddy/monthReview";
import { tightestBudget, weekendShare } from "@/utils/weekStats";
import LedgerSummary from "./LedgerSummary";
import StatsInsights from "./StatsInsights";
import FixedCostsSwitch from "./FixedCostsSwitch";
import { useChartFixed } from "./useChartFixed";
import PaymentsSwitch from "./PaymentsSwitch";
import { useChartPayments } from "./useChartPayments";
import { isPayment } from "../../../../functions/src/ledgerAggregate";
import {
  chartHiddenIds,
  fixedIdsOf,
  rollupsWithoutFixed,
  totalsWithoutFixed,
  withoutFixed,
} from "@/utils/fixedCosts";

const TREND_MONTHS = 6;
const NO_ROLLUPS: ReadonlyArray<LedgerRollup> = [];

type LedgerStatsProps = {
  ledger: Ledger;
  month: string;
  today: string;
  entries: ReadonlyArray<LedgerEntry>;
  /** This month of each sublog, as it counts here (useLedgerRollups). */
  rollups?: ReadonlyArray<LedgerRollup>;
  isLoading: boolean;
  /** Opens the budgets editor. */
  onEditBudget: () => void;
  /** Opens the categories window on its monthly total (stats page only). */
  onEditTotal?: (currency: Currency) => void;
  /** The period stepper and the buddy (phones), from the shell, for the summary. */
  periodNav: ReactNode;
  buddy: ReactNode;
  /** The aside on medium and wide screens: insights go there, open. */
  aside: HTMLElement | null;
  /** Opens the categories window ("manage" on the categories section). */
  onManageCategories?: () => void;
  /** The month review card, under the summary when it's due (S14 restyles it), given the
   *  month's budget result in the shown currency. */
  review?: (budget: BudgetSummary | null, currency: Currency) => ReactNode;
};

/**
 * Full stats for the viewed month. The viewed month is aggregated live from its loaded
 * entries (same aggregator as the backend, so it can't drift); earlier months come from
 * the derived month summaries written by the recomputeLedgerMonth function.
 */
export const LedgerStatsPanel = ({
  ledger,
  month,
  today,
  entries,
  rollups = NO_ROLLUPS,
  isLoading,
  onEditBudget,
  onEditTotal,
  periodNav,
  buddy,
  aside,
  review,
  onManageCategories,
}: LedgerStatsProps) => {
  const [chartMode, setChartMode] = useState<"bars" | "cumulative">("bars");
  const [fixedShown, setFixedShown] = useChartFixed();
  const [paymentsShown, setPaymentsShown] = useChartPayments();
  const agg = useMemo(() => mergeMonth(entries, rollups), [entries, rollups]);
  const { currency, currencies, setPicked } = useStatsCurrency(ledger, month, entries, rollups);
  const sublogLinks = useSublogLinks(ledger.categories ?? []);
  const sublogs = sublogPaths(sublogLinks, month, monthKeyOf(today));

  const trend = trailingMonths(month, TREND_MONTHS);
  const { byMonth, isLoading: monthsLoading } = useLedgerMonths({
    ledgerId: ledger.id,
    from: trend[0],
    to: month,
  });

  // A finished month is judged by the budgets it had, not today's.
  const { snapshots, isLoading: snapshotsLoading } = useBudgetSnapshots({
    ledgerId: ledger.id,
    from: month,
  });
  const categories = categoriesForMonth(month, ledger.categories ?? [], snapshots);
  const totals = totalsForMonth(month, ledger.monthlyBudget, snapshots);
  const catShares = categoryShares(agg, currency, categories);
  const catRows = categoryBudgetRows(agg, currency, categories);
  const budget = budgetSummary({
    month,
    today,
    currency,
    agg,
    categories,
    totals,
    previous: byMonth[shiftMonth(month, -1)],
  });
  const editTotal =
    onEditTotal && canEditTotal(month, today) ? () => onEditTotal(currency) : undefined;
  // The graphs (day by day, by person, the trend) can leave fixed costs out, and loans
  // and paybacks (split costs).
  const fixed = fixedIdsOf(categories);
  const hasPayments = entries.some(isPayment);
  const hasOneOffs = !!agg.oneOffByCategory;
  // A sublog's fixed costs count too, though its line here never is one.
  const hasFixed = fixed.size > 0 || !!agg.sublogFixedByCategory;
  const hidden = chartHiddenIds(fixed, fixedShown, paymentsShown);
  const hiddenKey = [...hidden].join();
  const chartAgg = useMemo(
    () =>
      hiddenKey
        ? mergeMonth(withoutFixed(entries, hidden), rollupsWithoutFixed(rollups, hidden))
        : agg,
    // hidden is rebuilt each render; its ids (hiddenKey) are what matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [agg, entries, rollups, hiddenKey],
  );
  const isShared = (ledger.memberUids?.length ?? 0) > 1;
  const people = isShared ? memberShares(chartAgg, currency, memberNames(entries, rollups)) : [];

  const insights = buildInsights({
    month,
    today,
    currency,
    agg,
    previous: byMonth[shiftMonth(month, -1)] ?? null,
    categories,
  });

  const totalsByMonth: Record<string, CurrencyAmounts | undefined> = {};
  for (const m of trend) {
    totalsByMonth[m] = m === month ? chartAgg.totals : totalsWithoutFixed(byMonth[m], hidden);
  }

  const hasEntries = hasSpending(agg);
  const segmentOf = categoryBarSegments(catShares, categories).segmentOf;
  // The trend and "vs last month" need the month summaries: before they're in, earlier
  // months would draw as nothing spent.
  const restLoading = isLoading || monthsLoading || snapshotsLoading;
  const previousMonth = shiftMonth(month, -1);
  const previousTotal = byMonth[previousMonth]?.totals?.[currency];

  return (
    <section className="LedgerStats" aria-label={`${formatMonth(month)} stats`}>
      <LedgerSummary
        variant="stats"
        ledger={ledger}
        month={month}
        today={today}
        entries={entries}
        rollups={rollups}
        isLoading={isLoading || snapshotsLoading}
        periodNav={periodNav}
        buddy={buddy}
        aside={null}
        onEditBudget={onEditBudget}
        currency={currency}
        categories={categories}
        totals={totals}
        compare={
          !monthsLoading && previousTotal
            ? `${formatAmount(previousTotal, currency)} in ${monthName(previousMonth)}`
            : undefined
        }
      />

      {!restLoading && review?.(budget, currency)}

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

      {restLoading ? (
        <p className="Ledger__empty">
          <LoadingDots />
        </p>
      ) : (
        <>
          {budget ? (
            <BudgetSection
              budget={budget}
              currency={currency}
              // With fixed costs set aside, the meter's segments are the rest.
              segments={budgetMeterSegments(
                budget.fixedSetAside > 0 ? catRows.filter((r) => !fixed.has(r.id)) : catRows,
                segmentOf,
                budget.isTotal,
              )}
              onEdit={onEditBudget}
              onEditTotal={editTotal}
            />
          ) : (
            <section className="LedgerStats__section" aria-label="Budget">
              <SectionLabel>budget</SectionLabel>
              <p className="LedgerStats__noBudget">
                <Icon type="wallet" size={20} />
                <span>
                  {hasAnyBudget(categories, totals)
                    ? `No ${currency} budget set.`
                    : "No monthly budget yet. Set a total for the month, or budgets per category, to see how much is left and where the month is heading."}
                </span>
              </p>
              <div className="LedgerStats__actions">
                {editTotal && <RowButton onClick={editTotal}>set a total</RowButton>}
                <RowButton onClick={onEditBudget}>
                  {hasAnyBudget(categories) ? "edit budgets" : "category budgets"}
                </RowButton>
              </div>
            </section>
          )}

          {!hasEntries && <p className="Ledger__empty">No entries in {formatMonth(month)} yet.</p>}

          <StatsInsights
            items={
              hasEntries
                ? insightLines(insights, currency, {
                    tight: tightestBudget(catRows, categories),
                    daysLeft: budget?.daysLeft ?? null,
                    weekends: weekendShare(monthDays(month), agg.byDay, currency, today),
                  })
                : []
            }
            aside={aside}
          />

          {(hasEntries || catRows.length > 0) && (
            <CategorySection
              rows={catRows}
              currency={currency}
              categories={categories}
              segmentOf={segmentOf}
              sublogs={sublogs}
              elapsedShare={monthElapsedShare(month, today)}
              onManage={onManageCategories}
              note={
                budget &&
                "Categories with a budget show progress toward it; the rest show their share of spending."
              }
            />
          )}

          {hasEntries && (hasFixed || hasOneOffs) && (
            <FixedCostsSwitch
              checked={fixedShown}
              onChange={setFixedShown}
              fixed={hasFixed}
              oneOffs={hasOneOffs}
            />
          )}
          {hasEntries && hasPayments && (
            <PaymentsSwitch checked={paymentsShown} onChange={setPaymentsShown} />
          )}

          {hasEntries && (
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
                series={dailySeries(month, chartAgg.byDay, currency, today)}
                mode={chartMode}
                currency={currency}
                barRadius={0}
                weekdays
              />
            </section>
          )}

          {hasEntries && isShared && people.length > 0 && (
            <section className="LedgerStats__section" aria-label="By person">
              <SectionLabel count={<span className="keep-case">{currency}</span>}>
                by person
              </SectionLabel>
              <ShareRows rows={people} currency={currency} label="Spending by person" />
            </section>
          )}

          <section className="LedgerStats__section" aria-label={`Last ${TREND_MONTHS} months`}>
            <SectionLabel count={<span className="keep-case">{currency}</span>}>
              last {TREND_MONTHS} months
            </SectionLabel>
            <SpendingChart
              series={monthlySeries(trend, totalsByMonth, currency)}
              mode="bars"
              currency={currency}
              barRadius={0}
              axisFormat="month"
            />
          </section>
        </>
      )}
    </section>
  );
};

const pct = (share: number) => `${Math.round(share * 100)}%`;

/**
 * Horizontal bars. Rows with a budget show progress toward it (capped fill, heavy border
 * when over); rows without show their share of the month's spending.
 */
export const ShareRows = ({
  rows,
  currency,
  label,
  segmentOf,
  sublogs,
  showPace = false,
  markUnbudgeted = false,
}: {
  rows: Array<Share & Partial<Pick<SortedCategoryRow, "budget" | "over" | "pace" | "oneOff">>>;
  currency: Currency;
  label: string;
  /** Category rows: each row's fill in the stacked bar, shown as a key swatch. */
  segmentOf?: ReadonlyMap<string, BarSegment>;
  /** Linked categories: the path into each sublog, or null when it can't be opened. */
  sublogs?: SublogPaths;
  /** Budgeted rows show their pace (1.0× = on pace) instead of the share used. */
  showPace?: boolean;
  /** Some categories have budgets: the others say "no budget" where the bar would be. */
  markUnbudgeted?: boolean;
}) => (
  // Without category fills (people), there's no swatch column: names start flush left.
  <ul
    className={cx("LedgerStats__shares", { "LedgerStats__shares--plain": !segmentOf })}
    aria-label={label}
  >
    {rows.map((row) => {
      const budgeted = row.budget !== undefined;
      const ratio = budgeted ? row.amount / row.budget! : row.share;
      const pace = showPace && row.pace !== undefined ? row.pace : undefined;
      const isSublog = !!sublogs?.has(row.id);
      // Spent here, but counted in no budget: said beside the row's note, not in its amount.
      const oneOff = (separated: boolean) =>
        !!row.oneOff && (
          <span className="LedgerStats__shares__oneOff">
            {separated && <span className="LedgerStats__shares__sep"> · </span>}+
            {formatAmount(row.oneOff, currency)} one-off
          </span>
        );
      return (
        <li
          key={row.id}
          className={cx({
            "LedgerStats__shares--over": row.over,
            "LedgerStats__shares--unbudgeted": markUnbudgeted && !budgeted && !isSublog,
          })}
        >
          {segmentOf?.has(row.id) ? (
            <span
              className={cx(`LedgerStats__swatch LedgerStats__bar__seg--${segmentOf.get(row.id)}`, {
                "LedgerStats__swatch--sublog": isSublog,
              })}
              aria-hidden="true"
            />
          ) : isSublog ? (
            <SublogMark className="LedgerStats__swatch" />
          ) : (
            segmentOf && (
              <span className="LedgerStats__swatch LedgerStats__swatch--none" aria-hidden="true" />
            )
          )}
          <span className="LedgerStats__shares__name keep-case" title={row.name}>
            {isSublog ? (
              <SublogName name={row.name} to={sublogs!.get(row.id) ?? undefined} />
            ) : (
              row.name
            )}
          </span>
          <span className="LedgerStats__shares__amount">{formatAmount(row.amount, currency)}</span>
          {pace !== undefined ? (
            <span
              className="LedgerStats__shares__pct"
              title={`pace: ${pace.toFixed(1)}× what the budget allows so far`}
            >
              {pace.toFixed(1)}×
            </span>
          ) : (
            <span
              className="LedgerStats__shares__pct"
              title={budgeted ? "of budget" : "of spending"}
            >
              {pct(ratio)}
            </span>
          )}
          {isSublog ? (
            // Its entries are in the sublog, so there's no bar to fill here.
            <span className="LedgerStats__shares__note">
              <span className="LedgerStats__shares__note--long">
                a sublog: its entries live in <span className="keep-case">{row.name}</span>
              </span>
              <span className="LedgerStats__shares__note--short">logged in its own log</span>
              {/* A sublog's one-offs are its own entries', still kept out of the budget. */}
              {oneOff(true)}
            </span>
          ) : (
            <>
              <span
                className={cx("Meter__track LedgerStats__shares__track", {
                  "Meter__track--budget": budgeted,
                  "Meter__track--over": row.over,
                })}
                aria-hidden="true"
              >
                <span className="Meter__fill" style={{ width: pct(Math.min(ratio, 1)) }} />
              </span>
              <span className="LedgerStats__shares__budget">
                {budgeted
                  ? `of ${formatAmount(row.budget!, currency)}`
                  : markUnbudgeted && (
                      <span className="LedgerStats__shares__noBudget">no budget</span>
                    )}
                {oneOff(budgeted || markUnbudgeted)}
              </span>
            </>
          )}
        </li>
      );
    })}
  </ul>
);

const SORT_KEY = "ML__stats_category_sort";
const SORTS: ReadonlyArray<{ sort: CategorySort; label: string }> = [
  { sort: "order", label: "default" },
  { sort: "amount", label: "amount" },
  { sort: "pace", label: "pace" },
];
const isSort = (v: unknown): v is CategorySort => SORTS.some((s) => s.sort === v);

/** The device's last category sort (a per-viewer convenience, so browser storage). */
const useCategorySort = () => {
  const [sort, setSort] = useState<CategorySort>(() => {
    const stored = storage.get(SORT_KEY);
    return isSort(stored) ? stored : "order";
  });
  const pick = (next: CategorySort) => {
    if (next === sort) return;
    setSort(next);
    storage.set(SORT_KEY, next);
    track("stats_sort", { sort: next });
  };
  return [sort, pick] as const;
};

/** The budget section's one action: a pencil, its words in the label and tooltip. */
export const EditBudgetAction = ({ onClick }: { onClick: () => void }) => (
  <SectionLabel.Action onClick={onClick} withIcon aria-label="edit budgets" title="edit budgets">
    <Icon type="pencil" size={20} />
  </SectionLabel.Action>
);

/**
 * "By category" on the month and period stats: the rows in the Categories-panel order,
 * by amount, or by budget pace (offered once anything has a budget).
 */
export const CategorySection = ({
  rows,
  currency,
  categories,
  segmentOf,
  sublogs,
  elapsedShare,
  note,
  onManage,
}: {
  rows: ReadonlyArray<BudgetRow>;
  currency: Currency;
  categories: ReadonlyArray<LedgerCategory>;
  segmentOf: ReadonlyMap<string, BarSegment>;
  sublogs?: SublogPaths;
  /** How much of the month or period has gone by (0–1), for pace. */
  elapsedShare: number;
  note?: string | null | false;
  /** Opens the categories window: the section's one text action. */
  onManage?: () => void;
}) => {
  const [picked, setSort] = useCategorySort();
  const canPace = rows.some((r) => r.budget !== undefined);
  const options = canPace ? SORTS : SORTS.filter((s) => s.sort !== "pace");
  const sort = picked === "pace" && !canPace ? "order" : picked;
  const sorted = sortCategoryRows(rows, sort, { categories, elapsedShare });
  return (
    <section className="LedgerStats__section" aria-label="Categories">
      {/* No "· JPY" count here: the rows carry their currency, and the tabs need the room. */}
      <SectionLabel
        aside={
          (rows.length > 1 || onManage) && (
            <span className="LedgerStats__labelTools">
              {rows.length > 1 && (
                <Segmented
                  weight="sub"
                  aria-label="sort categories by"
                  value={sort}
                  options={options.map((o) => ({ id: o.sort, label: o.label }))}
                  onChange={setSort}
                />
              )}
              {onManage && (
                <SectionLabel.Action
                  onClick={onManage}
                  withIcon
                  aria-label="manage categories"
                  title="manage categories"
                >
                  <Icon type="gear" size={20} />
                </SectionLabel.Action>
              )}
            </span>
          )
        }
      >
        categories
      </SectionLabel>
      {note && <p className="LedgerStats__note">{note}</p>}
      {sort === "pace" && (
        <p className="LedgerStats__note">
          Budgets spending fastest come first: 1.0× is on pace for the time gone by, and a fixed
          cost counts as on pace once it&apos;s paid in full.
        </p>
      )}
      <ShareRows
        rows={sorted}
        currency={currency}
        label="Spending by category"
        segmentOf={segmentOf}
        sublogs={sublogs}
        showPace={sort === "pace"}
        markUnbudgeted={canPace}
      />
    </section>
  );
};

const BudgetSection = ({
  budget,
  currency,
  segments,
  onEdit,
  onEditTotal,
}: {
  budget: BudgetSummary;
  currency: Currency;
  /** What counted against the budget, by category (budgetMeterSegments). */
  segments: BudgetMeterSegment[];
  onEdit: () => void;
  /** Makes the budget amount a button that opens the monthly total (current month). */
  onEditTotal?: () => void;
}) => {
  // With fixed costs set aside, the meter, the share and what's left are about the
  // discretionary budget (what the buddy judges); a line says what the fixed costs took.
  const setAside = budget.fixedSetAside > 0;
  const d = budget.discretionary;
  const format = (n: number) => formatAmount(n, currency);
  const lines: string[] = [];
  if (d.over) {
    lines.push(`Over budget by ${format(-d.remaining)}.`);
  } else {
    lines.push(`${format(d.remaining)} left${setAside ? " to spend" : ""}.`);
    if (budget.perDayLeft !== null && budget.daysLeft) {
      lines.push(
        `About ${format(budget.perDayLeft)} a day for the remaining ${budget.daysLeft} day${budget.daysLeft === 1 ? "" : "s"}.`,
      );
    }
  }
  if (d.projected !== null) {
    const diff = d.projected - d.budget;
    lines.push(
      `At this pace: about ${format(d.projected)} ${setAside ? "of everyday spending " : ""}by month end${
        Math.abs(diff) < 0.01
          ? ", right on budget."
          : diff > 0
            ? ` (${format(diff)} over).`
            : ` (${format(-diff)} under).`
      }`,
    );
  }
  const total = format(budget.budget);
  const totalAmount = onEditTotal ? (
    <button
      type="button"
      className="LedgerStats__budget__total"
      aria-label={`edit the monthly total (${total})`}
      onClick={onEditTotal}
    >
      {total}
    </button>
  ) : (
    total
  );
  return (
    <section
      className={cx("LedgerStats__section LedgerStats__budget", {
        "LedgerStats__budget--over": d.over,
      })}
      aria-label="Budget"
    >
      <SectionLabel
        count={<span className="keep-case">{currency}</span>}
        aside={<EditBudgetAction onClick={onEdit} />}
      >
        budget
      </SectionLabel>
      {/* On wide screens the summary row above carries the meter and this line. */}
      <BudgetMeter
        budget={d.budget}
        spent={d.spent}
        setAside={setAside ? { amount: budget.fixedSetAside, spent: budget.fixedSpent } : undefined}
        segments={segments}
        format={format}
        label={`${currency} budget used`}
        className="LedgerStats__budgetMeter"
      />
      <div className="LedgerStats__budgetCaption">
        <span>
          <strong>{pct(d.used)}</strong> of{" "}
          {setAside ? `${format(d.budget)} to spend` : totalAmount}
        </span>
        {budget.daysLeft !== null && (
          <span className="LedgerStats__days">
            {budget.daysLeft} day{budget.daysLeft === 1 ? "" : "s"} left
          </span>
        )}
      </div>
      <ul className="LedgerStats__lines">
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
        {setAside && (
          // One span: the bullets are a grid, and a bare button would be a cell of its own.
          <li>
            <span>
              Fixed costs: {format(budget.fixedSetAside)} set aside of the {totalAmount} budget,{" "}
              {format(budget.fixedSpent)} paid.
            </span>
          </li>
        )}
        {budget.oneOff > 0 && <li>One-offs: {format(budget.oneOff)}, not in the budget.</li>}
      </ul>
      <p className="LedgerStats__note">
        {budget.isTotal
          ? `Counts all ${currency} spending against the month's total.`
          : `Counts spending in categories that have a ${currency} budget.`}
        {setAside &&
          " Fixed costs are set aside first, at their budget (or last month's cost), and the rest is what there is to spend."}
        {onEditTotal && " Tap the budget to change the month's total."}
      </p>
    </section>
  );
};

/** A month's days, "YYYY-MM-DD". */
const monthDays = (month: string): string[] =>
  Array.from(
    { length: dayjs(`${month}-01`).daysInMonth() },
    (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`,
  );

/** What stands out in the month, one sentence each (for StatsInsights). */
const insightLines = (
  insights: ReturnType<typeof buildInsights>,
  currency: Currency,
  {
    tight,
    daysLeft,
    weekends,
  }: {
    /** The everyday budget nearest its limit (tightestBudget). */
    tight: (BudgetRow & { budget: number }) | null;
    /** Days left this month, counting today; null for past months. */
    daysLeft: number | null;
    /** Share spent on Saturdays and Sundays (weekendShare). */
    weekends: number | null;
  },
): string[] => {
  const { topCategory, vsLastMonth, noSpendDays, elapsed } = insights;
  const items: string[] = [];
  if (topCategory) {
    items.push(`Most spent on ${topCategory.name} (${pct(topCategory.share)} of ${currency}).`);
  }
  if (tight) {
    const gap = formatAmount(Math.abs(tight.budget - tight.amount), currency);
    items.push(
      tight.over
        ? `${tight.name} is ${gap} over its budget.`
        : daysLeft !== null
          ? `${tight.name} is ${gap} under its budget with ${daysLeft} day${daysLeft === 1 ? "" : "s"} left.`
          : `${tight.name} ended ${gap} under its budget.`,
    );
  }
  if (weekends !== null) items.push(`Weekends took ${pct(weekends)} of the month.`);
  if (vsLastMonth && vsLastMonth.change !== null) {
    const change = Math.round(Math.abs(vsLastMonth.change) * 100);
    items.push(
      change === 0
        ? `Same as this point last month (${formatAmount(vsLastMonth.previous, currency)}).`
        : `${change}% ${vsLastMonth.change > 0 ? "more" : "less"} than this point last month (${formatAmount(vsLastMonth.previous, currency)}).`,
    );
  }
  if (elapsed > 0) {
    items.push(
      noSpendDays === 0
        ? "Something logged every day so far."
        : `${noSpendDays} of ${elapsed} day${elapsed === 1 ? "" : "s"} with nothing logged.`,
    );
  }
  return items;
};

export default LedgerStatsPanel;
