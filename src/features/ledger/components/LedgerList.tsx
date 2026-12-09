import cx from "classnames";
import { Link } from "react-router-dom";
import { LoadingDots } from "@/components/LoadingDots";
import { HelpTip } from "@/components/HelpTip";

import { useCurrentUser } from "@/contexts";
import { useLedgerMonthTotals } from "@/hooks/useLedgerMonthTotals";
import { Ledger } from "@/types/ledger";
import { formatMonth, monthKeyOf, todayInTz } from "@/utils/ledger";
import { formatTotals } from "@/utils/ledgerEntries";
import { ManageLogButton } from "@/features/logActions/ManageLogButton";
import LogTrackedSwitch from "@/features/logActions/LogTrackedSwitch";
import { ManageTarget, manageTargetForLedger } from "@/features/logActions/manageTarget";

import "./Ledger.scss";

type LedgerListProps = {
  ledgers: Array<Ledger>;
  /** When given, each row gets a "manage" button (archive / delete). */
  onManage?: (target: ManageTarget) => void;
  /**
   * As on /me: each row gets its tracked switch (utils/trackedLogs) in a column under one
   * "tracked" header with a "?" that explains it.
   */
  showTracked?: boolean;
};

export const LedgerList = ({ ledgers, onManage, showTracked = false }: LedgerListProps) => {
  const { user } = useCurrentUser();
  const month = monthKeyOf(todayInTz(user?.timezone));
  const totals = useLedgerMonthTotals(
    ledgers.map((l) => l.id),
    month,
  );

  return (
    <ul className={cx("LedgerList", { "LedgerList--tracked": showTracked })}>
      {showTracked && (
        // One header over the switches' column, with the one explanation.
        <li className="LedgerList__head">
          <span className="LedgerList__headName">
            tracked
            <HelpTip label="What does tracked mean?">
              Tracked logs count toward your algorithm: your budget buddy follows them, and they're
              in your year in review. Untrack one that isn't really your own spending. Archiving a
              log untracks it too. Only you are affected.
            </HelpTip>
          </span>
        </li>
      )}
      {ledgers.map((ledger) => {
        const monthTotals = totals[ledger.id];
        const spent = monthTotals ? formatTotals(monthTotals) : "";
        const monthLine = (
          <small className="LedgerList__month">
            {monthTotals === undefined ? (
              <LoadingDots />
            ) : monthTotals === null ? (
              ""
            ) : (
              `${formatMonth(month)}: ${spent || "nothing yet"}`
            )}
          </small>
        );
        const title = (
          <span className="LedgerList__title">
            <Link to={`/l/${ledger.id}`}>{ledger.title}</Link>{" "}
            <small>
              {(ledger.memberUids?.length ?? 0) > 1
                ? `shared · ${ledger.memberUids.length} members`
                : "personal"}
            </small>
          </span>
        );
        const manage = onManage && (
          <ManageLogButton target={manageTargetForLedger(ledger)} onManage={onManage} />
        );
        return showTracked ? (
          // Columns: the log and this month's total | tracked | manage.
          <li key={ledger.id}>
            <span className="LedgerList__log">
              {title}
              {monthLine}
            </span>
            <LogTrackedSwitch
              className="LedgerList__tracked"
              logId={ledger.id}
              logTitle={ledger.title}
              from="my_logs"
              layout="row"
            />
            {manage}
          </li>
        ) : (
          <li key={ledger.id}>
            {title}
            <span className="LogRowActions">
              {monthLine}
              {manage}
            </span>
          </li>
        );
      })}
    </ul>
  );
};

export default LedgerList;
