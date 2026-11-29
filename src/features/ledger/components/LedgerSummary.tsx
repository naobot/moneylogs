import { ReactNode, useMemo } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import cx from "classnames";

import { LoadingDots } from "@/components/LoadingDots";
import BudgetMeter from "@/components/Meter";
import Icon from "@/components/Icon";
import { Ledger, LedgerEntry, LedgerRollup } from "@/types/ledger";
import { formatMonth, ledgerViewPath, monthKeyOf } from "@/utils/ledger";
import { formatAmount } from "@/utils/ledgerEntries";
import { hasAnyBudget } from "@/utils/ledgerCategories";
import {
  budgetMeterSegments,
  budgetSummary,
  categoryBarSegments,
  categoryBudgetRows,
  categoryShares,
} from "@/utils/ledgerStats";
import { hasSpending, mergeMonth } from "@/utils/sublogs";
import { useSublogLinks } from "@/features/ledger/sublogs/useSublogLinks";
import { CategoryBar } from "./LedgerStats";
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
}: LedgerSummaryProps) => {
  const categories = ledger.categories ?? [];
  const agg = useMemo(() => mergeMonth(entries, rollups), [entries, rollups]);
  const { currency } = useStatsCurrency(ledger, month, entries, rollups);
  const shares = categoryShares(agg, currency, categories);
  const { segmentOf } = categoryBarSegments(shares, categories);
  const sublogs = useSublogLinks(categories);
  const hasEntries = hasSpending(agg);
  const budget = budgetSummary({
    month,
    today,
    currency,
    agg,
    categories,
    totals: ledger.monthlyBudget,
  });
  const noBudget = !hasAnyBudget(categories, ledger.monthlyBudget);
  const statsPath = ledgerViewPath(ledger.id, "stats", month, monthKeyOf(today));
  const format = (n: number) => formatAmount(n, currency);

  const breakdown = (open: boolean) =>
    hasEntries &&
    !isLoading && (
      <Breakdown
        id={open ? "ledger-breakdown-aside" : "ledger-breakdown"}
        defaultOpen={open}
        month={month}
        shares={shares}
        categories={categories}
        sublogs={sublogs}
      />
    );

  return (
    <section
      className={cx("LedgerSummary", { "LedgerSummary--buddy": !!buddy })}
      aria-label={`${formatMonth(month)} total`}
    >
      <div className="LedgerSummary__nav">{periodNav}</div>

      <div className="LedgerSummary__total">
        <Link
          className="LedgerSummary__amount"
          to={statsPath}
          aria-label={`${formatMonth(month)} stats${isLoading ? ", loading" : ""}`}
        >
          {isLoading ? (
            <LoadingDots />
          ) : hasEntries ? (
            <Totals totals={agg.totals} />
          ) : (
            <span className="LedgerSummary__nothing">Nothing spent yet</span>
          )}
        </Link>
        {/* Medium screens: how much of the budget, beside the total (the rest goes under
            the meter). */}
        {!isLoading && budget && (
          <span className="LedgerSummary__share">
            {budget.over ? "over budget" : `${pct(budget.used)} of budget`}
          </span>
        )}
      </div>

      {buddy && <div className="LedgerSummary__buddy">{buddy}</div>}

      {!isLoading && (budget || hasEntries || noBudget) && (
        <div className="LedgerSummary__meter">
          {budget ? (
            <>
              <div className="LedgerSummary__caption">
                <button
                  type="button"
                  className={cx("LedgerSummary__budget", {
                    "LedgerSummary__budget--over": budget.over,
                  })}
                  title="Edit budgets"
                  onClick={onEditBudget}
                >
                  {budget.over ? (
                    `over budget by ${format(-budget.remaining)}`
                  ) : (
                    <>
                      <span className="LedgerSummary__used">
                        <strong>{pct(budget.used)}</strong> of{" "}
                      </span>
                      {format(budget.budget)} budget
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
                budget={budget.budget}
                spent={budget.spent}
                segments={budgetMeterSegments(
                  categoryBudgetRows(agg, currency, categories),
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
              {noBudget && (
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
