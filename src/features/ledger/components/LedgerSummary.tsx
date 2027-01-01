import { ReactNode, useMemo } from "react";
import { splitLogOf } from "@/utils/split";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import cx from "classnames";

import { LoadingDots } from "@/components/LoadingDots";
import BudgetMeter from "@/components/Meter";
import Icon from "@/components/Icon";
import { Currency } from "@/types/user";
import { CurrencyAmounts, Ledger, LedgerCategory, LedgerEntry, LedgerRollup } from "@/types/ledger";
import { formatMonth, ledgerViewPath, monthKeyOf, shiftMonth } from "@/utils/ledger";
import { formatAmount, orderedCurrencies } from "@/utils/ledgerEntries";
import { hasAnyBudget } from "@/utils/ledgerCategories";
import {
  budgetMeterSegments,
  budgetSummary,
  categoryBarSegments,
  categoryBudgetRows,
  categoryShares,
  needsLastMonth,
} from "@/utils/ledgerStats";
import { fixedIdsOf } from "@/utils/fixedCosts";
import { useLedgerMonths } from "@/hooks/useLedgerMonths";
import { hasSpending, mergeMonth, parentInMyLogs } from "@/utils/sublogs";
import { useGetMyLedgers } from "@/hooks/useGetMyLedgers";
import { useSublogLinks } from "@/features/ledger/sublogs/useSublogLinks";
import { CategoryBar } from "./CategoryBar";
import { useStatsCurrency } from "./useStatsCurrency";
import Breakdown from "./Breakdown";
import Totals from "./Totals";

const NO_ROLLUPS: ReadonlyArray<LedgerRollup> = [];

const pct = (share: number) => `${Math.round(share * 100)}%`;

type LedgerSummaryProps = {
  ledger: Ledger;
  month: string;
  today: string;
  entries: ReadonlyArray<LedgerEntry>;
  /** This month of each sublog, as it counts here (useLedgerRollups). */
  rollups?: ReadonlyArray<LedgerRollup>;
  isLoading: boolean;
  /** The month stepper, from the shell. */
  periodNav: ReactNode;
  /** The budget buddy on phones; null where the aside holds it. */
  buddy: ReactNode;
  /** The aside on medium and wide screens: the breakdown goes there, open. */
  aside: HTMLElement | null;
  /** Opens the budgets editor. */
  onEditBudget: () => void;
  /**
   * stats: the top of the stats view. The total isn't a link (this is stats), there's no
   * breakdown (the categories section is right below), and the meter joins the row only
   * on wide screens (narrower, the budget section has it).
   */
  variant?: "entries" | "stats";
  /** The stats view's chosen currency (else the month's most-used one). */
  currency?: Currency;
  /** The budgets the month had (stats on a past month), else the log's current ones. */
  categories?: ReadonlyArray<LedgerCategory>;
  totals?: CurrencyAmounts;
  /** A muted line under the total: "52,900 JPY in october". */
  compare?: ReactNode;
};

/**
 * The top of the entries view (2026-11 audit): the month stepper, the month's total in
 * display numerals, the budget meter split by category, and the category breakdown behind
 * [+]. One number, one meter: without a budget the category bar stands in for the meter,
 * with a way to set one. On phones the buddy shares the total's row; on wider screens it
 * and the breakdown (open) are in the aside.
 */
export const LedgerSummary = ({
  ledger,
  month,
  today,
  entries,
  rollups = NO_ROLLUPS,
  isLoading,
  periodNav,
  buddy,
  aside,
  onEditBudget,
  variant = "entries",
  currency: chosen,
  categories = ledger.categories ?? [],
  totals = ledger.monthlyBudget,
  compare,
}: LedgerSummaryProps) => {
  const stats = variant === "stats";
  const agg = useMemo(
    () => mergeMonth(entries, rollups, splitLogOf(ledger)),
    [entries, rollups, ledger],
  );
  const { currency: mostUsed } = useStatsCurrency(ledger, month, entries, rollups);
  const currency = chosen ?? mostUsed;
  const shares = categoryShares(agg, currency, categories);
  const { segmentOf } = categoryBarSegments(shares, categories);
  const sublogs = useSublogLinks(categories);
  const hasEntries = hasSpending(agg);
  // An unbudgeted fixed cost under a monthly total is set aside at last month's spend:
  // read last month only then.
  const previousMonth = shiftMonth(month, -1);
  const { byMonth } = useLedgerMonths({
    ledgerId: needsLastMonth(categories, totals, currency) ? ledger.id : undefined,
    from: previousMonth,
    to: previousMonth,
  });
  const budget = budgetSummary({
    month,
    today,
    currency,
    agg,
    categories,
    totals,
    previous: byMonth[previousMonth],
  });
  // The meter and its caption are about the discretionary budget: fixed costs (rent,
  // bills) take a hatched block at the start, set aside, and don't fill the meter.
  const spending = budget?.discretionary;
  const setAside = budget && budget.fixedSetAside > 0 ? budget.fixedSetAside : 0;
  const fixedIds = fixedIdsOf(categories);
  const noBudget = !hasAnyBudget(categories, totals);
  const statsPath = ledgerViewPath(ledger.id, "stats", month, monthKeyOf(today));
  const format = (n: number) => formatAmount(n, currency);

  const breakdown = (open: boolean) =>
    !stats &&
    hasEntries &&
    !isLoading && (
      <Breakdown
        id={open ? "ledger-breakdown-aside" : "ledger-breakdown"}
        note={open ? "month" : "count"}
        defaultOpen={open}
        month={month}
        shares={shares}
        categories={categories}
        sublogs={sublogs}
      />
    );

  const amount = isLoading ? (
    <LoadingDots />
  ) : hasEntries ? (
    // Only income logged so far: nothing spent, in the month's currency.
    <Totals totals={Object.keys(agg.totals).length ? agg.totals : { [currency]: 0 }} />
  ) : (
    <span className="LedgerSummary__nothing">Nothing spent yet</span>
  );

  // Stats has its own budget section, so without a budget there's nothing to show here.
  const showMeter = !isLoading && (stats ? !!budget : budget || hasEntries || noBudget);
  // A sublog with no budget of its own: its budget lives in the parent, so no meter and
  // no "set budget", just where it's set.
  const sublogNoBudget = !stats && !!ledger.parentLink && noBudget;
  const { ledgers: myLedgers } = useGetMyLedgers({ enabled: sublogNoBudget });
  const parentTitle = sublogNoBudget ? parentInMyLogs(ledger, myLedgers)?.parent.title : undefined;

  return (
    <section
      className={cx("LedgerSummary", {
        "LedgerSummary--buddy": !!buddy,
        "LedgerSummary--stats": stats,
      })}
      aria-label={`${formatMonth(month)} total`}
    >
      <div className="LedgerSummary__nav">{periodNav}</div>

      <div className="LedgerSummary__total">
        {/* Medium and wide: a caption over the total, beside the stepper. */}
        <span className="LedgerSummary__spent">spent</span>
        {stats ? (
          <strong className="LedgerSummary__amount">{amount}</strong>
        ) : (
          <Link
            className="LedgerSummary__amount"
            to={statsPath}
            aria-label={`${formatMonth(month)} stats${isLoading ? ", loading" : ""}`}
          >
            {amount}
          </Link>
        )}
        {compare && !isLoading && <span className="LedgerSummary__compare">{compare}</span>}
        {/* Income never counts against spending, so it gets its own quiet line. */}
        {agg.income && !isLoading && (
          <span className="LedgerSummary__compare LedgerSummary__income">
            income{" "}
            {orderedCurrencies(agg.income)
              .map((c) => `+${formatAmount(agg.income![c]!, c)}`)
              .join(" · ")}
          </span>
        )}
        {sublogNoBudget && !isLoading && (
          <span className="LedgerSummary__compare">
            no budget here
            {parentTitle && (
              <>
                {" · "}
                <span className="keep-case">{parentTitle}</span> sets it
              </>
            )}
          </span>
        )}
        {/* Medium screens: how much of the budget, beside the total (the rest goes under
            the meter). Over budget, the caption under the meter already says so, with by
            how much, so nothing here. */}
        {!isLoading && spending && !spending.over && (
          <span className="LedgerSummary__share">{`${pct(spending.used)} of budget`}</span>
        )}
      </div>

      {buddy && <div className="LedgerSummary__buddy">{buddy}</div>}

      {showMeter && (
        <div className="LedgerSummary__meter">
          {budget && spending ? (
            <>
              <div className="LedgerSummary__caption">
                <button
                  type="button"
                  className={cx("LedgerSummary__budget", {
                    "LedgerSummary__budget--over": spending.over,
                  })}
                  title="Edit budgets"
                  onClick={onEditBudget}
                >
                  {spending.over ? (
                    `over budget by ${format(-spending.remaining)}`
                  ) : (
                    <>
                      <span className="LedgerSummary__used">
                        <strong>{pct(spending.used)}</strong> of{" "}
                      </span>
                      {format(spending.budget)} {setAside ? "to spend" : "budget"}
                    </>
                  )}
                </button>
                {budget.daysLeft !== null && (
                  <span className="LedgerSummary__days">
                    {budget.daysLeft} day{budget.daysLeft === 1 ? "" : "s"} left
                  </span>
                )}
              </div>
              <BudgetMeter
                budget={spending.budget}
                spent={spending.spent}
                setAside={setAside ? { amount: setAside, spent: budget.fixedSpent } : undefined}
                segments={budgetMeterSegments(
                  categoryBudgetRows(agg, currency, categories).filter(
                    (r) => !setAside || !fixedIds.has(r.id),
                  ),
                  segmentOf,
                  budget.isTotal,
                )}
                format={format}
                label={`${currency} budget used`}
              />
            </>
          ) : (
            <>
              {hasEntries && (
                <Link className="LedgerSummary__bar" to={statsPath} tabIndex={-1} aria-hidden>
                  <CategoryBar
                    shares={shares}
                    currency={currency}
                    categories={categories}
                    sublogs={sublogs}
                  />
                </Link>
              )}
              {noBudget && !sublogNoBudget && (
                <button type="button" className="LedgerSummary__cta" onClick={onEditBudget}>
                  <Icon type="wallet" size={20} />
                  set budget
                </button>
              )}
            </>
          )}
        </div>
      )}

      {aside ? (
        createPortal(breakdown(true), aside)
      ) : (
        <div className="LedgerSummary__breakdown">{breakdown(false)}</div>
      )}
    </section>
  );
};

export default LedgerSummary;
