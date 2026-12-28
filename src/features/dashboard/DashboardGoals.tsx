import Icon from "@/components/Icon";
import SectionLabel from "@/components/SectionLabel";
import { useCurrentUser } from "@/contexts";
import { useGoals } from "@/hooks/useGoals";
import type { Goal } from "@/types/goal";
import type { Ledger } from "@/types/ledger";
import { GoalRow } from "@/features/goals/GoalRow";
import { MAX_OPEN_GOALS } from "../../../functions/src/goalPlan";

/** How many open goals home shows; the rest are on /goals. */
export const DASHBOARD_GOALS = 3;

type DashboardGoalsProps = {
  /** The person's financial logs, to read each goal's progress from. */
  ledgers: ReadonlyArray<Ledger>;
  today: string;
};

/**
 * Home's goals (mockups: Main): the open goals ending soonest, up to three, each a
 * compact row (sentence, %, meter, "december · on track · 4 days left") linking to
 * /goals. "+ new goal" opens the wizard there. With none open, one line says what a
 * goal is. Hidden while loading, and for anyone without a financial log to set one on.
 */
export const DashboardGoals = ({ ledgers, today }: DashboardGoalsProps) => {
  const { user } = useCurrentUser();
  const { open, isLoading } = useGoals(user?.id);
  if (isLoading || ledgers.length === 0) return null;
  return <DashboardGoalsView open={open} ledgers={ledgers} today={today} />;
};

/** The section without its data, for tests. */
export const DashboardGoalsView = ({
  open,
  ledgers,
  today,
}: DashboardGoalsProps & { open: ReadonlyArray<Goal> }) => {
  const shown = open.slice(0, DASHBOARD_GOALS);
  const seeAll = `see all ${open.length} goals`;
  const canAdd = open.length < MAX_OPEN_GOALS;
  return (
    <section className="Dashboard__section DashboardGoals" aria-labelledby="dashboard-goals">
      <SectionLabel
        id="dashboard-goals"
        count={open.length || undefined}
        aside={
          <>
            {canAdd && (
              <SectionLabel.Action to="/goals?new" withIcon>
                <Icon type="plus" size={16} />
                new goal
              </SectionLabel.Action>
            )}
            {open.length > 0 && (
              <SectionLabel.Action to="/goals" withIcon aria-label={seeAll}>
                <span className="Dashboard__seeAll" title={seeAll}>
                  {open.length}
                  <Icon type="caret" size={14} />
                </span>
              </SectionLabel.Action>
            )}
          </>
        }
      >
        goals
      </SectionLabel>
      {shown.length > 0 ? (
        <ul className="GoalList GoalList--compact">
          {shown.map((goal) => (
            <GoalRow
              key={goal.id}
              goal={goal}
              ledger={ledgers.find((l) => l.id === goal.ledgerId)}
              today={today}
              to="/goals"
              compact
            />
          ))}
        </ul>
      ) : (
        <p className="Dashboard__empty">Set a goal for a month, a year or a stretch of your own.</p>
      )}
    </section>
  );
};
