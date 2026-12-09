import { isTracked } from "@/utils/trackedLogs";
import { useState } from "react";
import { useGetLedgerEntries } from "@/hooks/useGetLedgerEntries";
import { useLedgerRollups } from "@/hooks/useLedgerRollups";
import { Ledger } from "@/types/ledger";
import { formatMonth } from "@/utils/ledger";
import LedgerShell, { LedgerShellContext } from "./LedgerShell";
import { LedgerStatsPanel } from "./LedgerStats";
import PeriodStats from "./PeriodStats";
import WeekStats from "./WeekStats";
import MonthReviewCard from "./MonthReviewCard";
import RowButton from "@/components/RowButton";
import { useCurrentUser } from "@/contexts";
import ShareCardModal from "@/features/share/ShareCardModal";
import { monthName } from "@/features/ledger/buddy/monthReview";

type LedgerStatsViewProps = {
  ledger: Ledger;
};

/** The stats view of a financial log (/l/:ledgerId/stats). */
export const LedgerStatsView = ({ ledger }: LedgerStatsViewProps) => (
  <LedgerShell ledger={ledger} view="stats">
    {(ctx) =>
      ctx.period.kind === "month" ? (
        <MonthStats ledger={ledger} {...ctx} />
      ) : ctx.period.kind === "week" ? (
        <WeekStats
          key={ctx.period.key}
          ledger={ledger}
          period={ctx.period}
          today={ctx.today}
          periodNav={ctx.periodNav}
          buddy={ctx.buddy}
          aside={ctx.aside}
          onManageCategories={ctx.manageCategories}
        />
      ) : (
        <PeriodStats
          key={ctx.period.key}
          ledger={ledger}
          period={ctx.period}
          today={ctx.today}
          onEditBudget={ctx.openBudgets}
          periodNav={ctx.periodNav}
          buddy={ctx.buddy}
          aside={ctx.aside}
          onManageCategories={ctx.manageCategories}
        />
      )
    }
  </LedgerShell>
);

const MonthStats = ({
  ledger,
  month,
  today,
  openBudgets,
  openBudgetsForReview,
  openTotal,
  periodNav,
  buddy,
  aside,
  manageCategories,
}: LedgerStatsViewProps & LedgerShellContext) => {
  const { user } = useCurrentUser();
  const entriesQuery = useGetLedgerEntries({ ledgerId: ledger.id, month });
  const rollupsQuery = useLedgerRollups({ ledger, month });
  const { entries } = entriesQuery;
  const isLoading = entriesQuery.isLoading || rollupsQuery.isLoading;
  const isError = entriesQuery.isError || rollupsQuery.isError;
  const [sharing, setSharing] = useState(false);
  // Mine here, or in a sublog that rolls up into this month: the card counts both.
  const hasMine =
    entries.some((e) => e.authorUid === user?.userId) ||
    rollupsQuery.rollups.some((r) => !!user && !!r.byMember?.[user.userId]);
  if (isError) {
    return (
      <>
        {periodNav}
        <p className="error-message">Couldn't load stats for {formatMonth(month)}.</p>
      </>
    );
  }
  return (
    <>
      <LedgerStatsPanel
        onManageCategories={manageCategories}
        periodNav={periodNav}
        buddy={buddy}
        aside={aside}
        // The month review is the buddy's: none in a log this person untracked.
        review={
          isTracked(user, ledger.id)
            ? (budget, currency) => (
                <MonthReviewCard
                  ledger={ledger}
                  month={month}
                  today={today}
                  budget={budget}
                  currency={currency}
                  onEditBudget={openBudgetsForReview}
                />
              )
            : undefined
        }
        ledger={ledger}
        month={month}
        today={today}
        entries={entries}
        rollups={rollupsQuery.rollups}
        isLoading={isLoading}
        onEditBudget={openBudgets}
        onEditTotal={openTotal}
      />
      {hasMine && (
        <div className="LedgerStats__share">
          <RowButton onClick={() => setSharing(true)}>share {monthName(month)}</RowButton>
        </div>
      )}
      {sharing && (
        <ShareCardModal
          card="breakdown"
          ledger={ledger}
          month={month}
          today={today}
          onClose={() => setSharing(false)}
        />
      )}
    </>
  );
};

export default LedgerStatsView;
