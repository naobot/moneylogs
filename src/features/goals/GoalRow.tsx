import cx from "classnames";

import type { Goal } from "@/types/goal";
import type { Ledger } from "@/types/ledger";
import { useGoalProgress } from "@/hooks/useGoals";
import { useDateFormat } from "@/utils/dateFormat";
import { formatAmount } from "@/utils/ledgerEntries";
import { goalSentence, OUTCOME_WORDS, periodLabel, progressDetail } from "@/utils/goals";
import type { GoalProgress } from "../../../functions/src/goalPlan";

type GoalRowProps = {
  goal: Goal;
  /** Its log; undefined when the person can no longer read it. */
  ledger: Ledger | undefined;
  today: string;
  /** Show which log it's on (when there's more than one). */
  showLog?: boolean;
  onOpen?: () => void;
};

/**
 * One open goal (mockups: GoalsPage): its sentence, a meter against the dashed limit
 * with a tick where today's pace sits, and how it's going. Over inverts the % and
 * thickens the frame; upcoming goals sit dotted.
 */
export const GoalRow = ({ goal, ledger, today, showLog, onOpen }: GoalRowProps) => {
  const progress = useGoalProgress(goal, ledger, today);
  return (
    <GoalRowView
      goal={goal}
      ledger={ledger}
      today={today}
      showLog={showLog}
      onOpen={onOpen}
      progress={progress}
    />
  );
};

/** GoalRow without its data, for tests. */
export const GoalRowView = ({
  goal,
  ledger,
  today,
  showLog,
  onOpen,
  progress,
}: GoalRowProps & { progress: GoalProgress | null | undefined }) => {
  const { prefs } = useDateFormat();
  const categories = ledger?.categories ?? [];
  const over = progress?.state === "over";
  const upcoming = progress?.phase === "upcoming";
  const pct =
    progress && progress.limit !== null && !upcoming ? Math.round(progress.share * 100) : null;

  return (
    <li className={cx("GoalRow", { "GoalRow--over": over, "GoalRow--upcoming": upcoming })}>
      <button type="button" className="GoalRow__button" onClick={onOpen} disabled={!onOpen}>
        <span className="GoalRow__top">
          <strong className="GoalRow__sentence">{goalSentence(goal, categories, today)}</strong>
          <span className={cx("GoalRow__pct", { "GoalRow__pct--over": over })}>
            {pct === null ? "" : `${pct}%`}
          </span>
        </span>
        <span className="GoalRow__meta">
          {periodLabel(goal.period, today, prefs)}
          {showLog && ledger && (
            <>
              {" · "}
              <span className="keep-case">{ledger.title}</span>
            </>
          )}
        </span>
        <span
          className={cx("GoalRow__track", {
            "GoalRow__track--over": over,
            "GoalRow__track--upcoming": upcoming,
          })}
          aria-hidden="true"
        >
          <span
            className="GoalRow__fill"
            style={{ width: `${Math.min(100, (progress?.share ?? 0) * 100)}%` }}
          />
          {progress?.phase === "running" && (
            <span className="GoalRow__pace" style={{ left: `${progress.elapsedShare * 100}%` }} />
          )}
        </span>
        <span className="GoalRow__detail">
          {progress === undefined
            ? "…"
            : progress === null
              ? "its log isn't open to you any more"
              : `${progress.limit !== null && !upcoming ? `${formatAmount(round2(progress.spent), goal.currency)} of ${formatAmount(round2(progress.limit), goal.currency)} · ` : ""}${progressDetail(progress, goal.period, goal.currency, prefs)}`}
        </span>
      </button>
    </li>
  );
};

/** A goal that's over: what it was, and how it went. */
export const PastGoalRow = ({
  goal,
  ledger,
  today,
}: {
  goal: Goal;
  ledger: Ledger | undefined;
  today: string;
}) => {
  const { prefs } = useDateFormat();
  const result = goal.result!;
  return (
    <li className={cx("GoalRow GoalRow--past", { "GoalRow--missed": result.status === "missed" })}>
      <div className="GoalRow__button">
        <span className="GoalRow__top">
          <span className="GoalRow__sentence">
            {goalSentence(goal, ledger?.categories ?? [], today)}
          </span>
          <strong className="GoalRow__outcome">{OUTCOME_WORDS[result.status]}</strong>
        </span>
        <span className="GoalRow__meta">
          {periodLabel(goal.period, today, prefs)}
          {` · ${formatAmount(round2(result.spent), goal.currency)} of ${formatAmount(round2(result.limit), goal.currency)}`}
        </span>
      </div>
    </li>
  );
};

const round2 = (n: number) => Math.round(n * 100) / 100;
