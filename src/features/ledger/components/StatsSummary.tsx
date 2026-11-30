import { ReactNode } from "react";
import cx from "classnames";

type StatsSummaryProps = {
  /** "Q4 2026", "23 Nov – 29 Nov": names the section. */
  label: string;
  periodNav: ReactNode;
  /** The total, or what stands in for it (loading, "Nothing spent yet"). */
  amount: ReactNode;
  /** A muted line under it: "38,200 JPY last week". */
  compare?: ReactNode;
  /** The buddy on phones; null where the aside holds it. */
  buddy: ReactNode;
};

/**
 * The top of a week's, quarter's or year's stats: the stepper, the total in display
 * numerals and the buddy, laid out as the month's LedgerSummary (same classes). These
 * periods have no budget meter of their own in the row.
 */
export const StatsSummary = ({ label, periodNav, amount, compare, buddy }: StatsSummaryProps) => (
  <section
    className={cx("LedgerSummary LedgerSummary--stats", { "LedgerSummary--buddy": !!buddy })}
    aria-label={`${label} total`}
  >
    <div className="LedgerSummary__nav">{periodNav}</div>
    <div className="LedgerSummary__total">
      <span className="LedgerSummary__spent">spent</span>
      <strong className="LedgerSummary__amount">{amount}</strong>
      {compare && <span className="LedgerSummary__compare">{compare}</span>}
    </div>
    {buddy && <div className="LedgerSummary__buddy">{buddy}</div>}
  </section>
);

export default StatsSummary;
