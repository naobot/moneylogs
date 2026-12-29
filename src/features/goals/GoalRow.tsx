import cx from "classnames";
import { Link } from "react-router-dom";

import type { Goal } from "@/types/goal";
import type { Ledger } from "@/types/ledger";
import { useGoalProgress } from "@/hooks/useGoals";
import { useDateFormat } from "@/utils/dateFormat";
import { formatAmount } from "@/utils/ledgerEntries";
import { goalSentence, outcomeWords, periodLabel, progressDetail } from "@/utils/goals";
import type { GoalProgress } from "../../../functions/src/goalPlan";

import "./Goals.scss";

type GoalRowProps = {
  goal: Goal;
  /** Its log; undefined when the person can no longer read it. */
  ledger: Ledger | undefined;
  today: string;
  /** Show which log it's on (when there's more than one). */
  showLog?: boolean;
  /** The names of the circles it's in, if any. */
  circles?: ReadonlyArray<string>;
  onOpen?: () => void;
  /** A link instead (home's rows, to /goals). */
  to?: string;
  /**
   * Home's row: no figures and no meta line; the period leads the detail line
   * ("december · on track · 4 days left").
   */
  compact?: boolean;
};

/**
 * One open goal (mockups: GoalsPage): its sentence, a meter against the dashed limit
 * with a tick where today's pace sits, and how it's going. Over inverts the % and
 * thickens the frame; upcoming goals sit dotted.
 */
export const GoalRow = ({ goal, ledger, today, ...rest }: GoalRowProps) => {
  const progress = useGoalProgress(goal, ledger, today);
  return <GoalRowView goal={goal} ledger={ledger} today={today} progress={progress} {...rest} />;
};

/** GoalRow without its data, for tests. */
export const GoalRowView = ({
  goal,
  ledger,
  today,
  showLog,
  circles = [],
  onOpen,
  to,
  compact,
  progress,
}: GoalRowProps & { progress: GoalProgress | null | undefined }) => {
  const { prefs } = useDateFormat();
  const categories = ledger?.categories ?? [];
  const over = progress?.state === "over";
  const upcoming = progress?.phase === "upcoming";
  const pct =
    progress && progress.limit !== null && !upcoming ? Math.round(progress.share * 100) : null;

  const content = (
    <>
      <span className="GoalRow__top">
        <strong className="GoalRow__sentence">{goalSentence(goal, categories, today)}</strong>
        <span className={cx("GoalRow__pct", { "GoalRow__pct--over": over })}>
          {pct === null ? "" : `${pct}%`}
        </span>
      </span>
      {!compact && (
        <span className="GoalRow__meta">
          {periodLabel(goal.period, today, prefs)}
          {showLog && ledger && (
            <>
              {" · "}
              <span className="keep-case">{ledger.title}</span>
            </>
          )}
          {circles.length > 0 && (
            <>
              {" · in "}
              <span className="keep-case">{circles.join(", ")}</span>
            </>
          )}
        </span>
      )}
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
            : compact
              ? `${periodLabel(goal.period, today, prefs)} · ${progressDetail(progress, goal.period, goal.currency, prefs)}`
              : `${progress.limit !== null && !upcoming ? `${formatAmount(round2(progress.spent), goal.currency)} of ${formatAmount(round2(progress.limit), goal.currency)} · ` : ""}${progressDetail(progress, goal.period, goal.currency, prefs)}`}
      </span>
    </>
  );

  return (
    <li
      className={cx("GoalRow", {
        "GoalRow--over": over,
        "GoalRow--upcoming": upcoming,
        "GoalRow--compact": compact,
      })}
    >
      {to ? (
        <Link to={to} className="GoalRow__button">
          {content}
        </Link>
      ) : (
        <button type="button" className="GoalRow__button" onClick={onOpen} disabled={!onOpen}>
          {content}
        </button>
      )}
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
          <strong className="GoalRow__outcome">{outcomeWords(result)}</strong>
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
