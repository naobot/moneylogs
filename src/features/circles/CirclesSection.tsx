import { Link } from "react-router-dom";
import cx from "classnames";

import Icon from "@/components/Icon";
import SectionLabel from "@/components/SectionLabel";
import { useCurrentUser } from "@/contexts";
import { useCircleMembers } from "@/hooks/useCircles";
import type { Circle, CircleInvite, CircleMember } from "@/types/circle";
import { useDateFormat } from "@/utils/dateFormat";
import { periodLabel } from "@/utils/goals";
import { MAX_OPEN_CIRCLES } from "../../../functions/src/circlePlan";
import { arrangeCircles, circlePhase, memberStanding } from "./circleWords";

import "./Circles.scss";

type CirclesSectionProps = {
  circles: ReadonlyArray<Circle>;
  invites: ReadonlyArray<CircleInvite>;
  today: string;
  /** Opens the new-circle wizard; absent when no circle can be started. */
  onNew?: () => void;
};

/**
 * /goals' circles (mockups: GoalsCircles): invites waiting first, then each circle you're
 * in with how you're doing in it, linking to its page. With none, a line on what a circle
 * is and "start a circle".
 */
export const CirclesSection = ({ circles, invites, today, onNew }: CirclesSectionProps) => {
  const { open, ended } = arrangeCircles(circles, today);
  const canStart = !!onNew && open.length < MAX_OPEN_CIRCLES;
  return (
    <section aria-labelledby="goals-circles" className="CirclesSection">
      <SectionLabel
        id="goals-circles"
        count={open.length || undefined}
        aside={
          canStart ? (
            <SectionLabel.Action onClick={onNew} withIcon>
              <Icon type="plus" size={16} />
              new circle
            </SectionLabel.Action>
          ) : undefined
        }
      >
        circles
      </SectionLabel>
      {invites.length > 0 && (
        <ul className="CircleList CircleList--invites">
          {invites.map((invite) => (
            <CircleInviteRow key={invite.circleId} invite={invite} />
          ))}
        </ul>
      )}
      {open.length > 0 && (
        <ul className="CircleList">
          {open.map((circle) => (
            <CircleListRow key={circle.id} circle={circle} today={today} />
          ))}
        </ul>
      )}
      {open.length === 0 && invites.length === 0 && (
        <div className="GoalsPage__empty">
          <p>
            A circle is a few friends, each with a goal of their own for the same days. You see each
            other's % and how it's going, never amounts.
          </p>
        </div>
      )}
      {ended.length > 0 && (
        <ul className="CircleList CircleList--ended">
          {ended.map((circle) => (
            <CircleListRow key={circle.id} circle={circle} today={today} />
          ))}
        </ul>
      )}
    </section>
  );
};

/** "Mika asked you into january, gently" → its page. */
export const CircleInviteRow = ({ invite }: { invite: CircleInvite }) => (
  <li className="GoalRow CircleRow CircleRow--invite">
    <Link to={`/c/${invite.circleId}`} className="GoalRow__button">
      <span className="GoalRow__top">
        <span className="GoalRow__sentence">
          {invite.invitedByName || "A friend"} asked you into{" "}
          <strong className="keep-case">{invite.title}</strong>
        </span>
        <span className="CircleRow__tag">invite</span>
      </span>
    </Link>
  </li>
);

/** One circle: its name, your % and standing, its days and how many are in it. */
export const CircleListRow = ({
  circle,
  today,
  compact,
}: {
  circle: Circle;
  today: string;
  compact?: boolean;
}) => {
  const { user } = useCurrentUser();
  const members = useCircleMembers(circle.id);
  const mine = members.data.find((m) => m.userDocId === user?.id);
  return <CircleListRowView circle={circle} today={today} mine={mine} compact={compact} />;
};

/** The row without its data, for tests. */
export const CircleListRowView = ({
  circle,
  today,
  mine,
  compact,
}: {
  circle: Circle;
  today: string;
  /** Your member doc; undefined while loading. */
  mine: CircleMember | undefined;
  compact?: boolean;
}) => {
  const { prefs } = useDateFormat();
  const phase = circlePhase(circle.period, today);
  const standing = mine ? memberStanding(mine, circle.period, today) : null;
  const count = circle.members.length;
  return (
    <li className={cx("GoalRow CircleRow", { "CircleRow--ended": phase === "ended" })}>
      <Link to={`/c/${circle.id}`} className="GoalRow__button">
        <span className="GoalRow__top">
          <strong className="GoalRow__sentence keep-case">{circle.title}</strong>
          <span className={cx("GoalRow__pct", { "GoalRow__pct--over": standing?.over })}>
            {standing?.pct === null || standing?.pct === undefined ? "" : `${standing.pct}%`}
          </span>
        </span>
        <span className="GoalRow__detail">
          {periodLabel(circle.period, today, prefs)}
          {!compact && ` · ${count === 1 ? "just you" : `${count} in it`}`}
          {standing ? ` · ${standing.words}` : ""}
        </span>
      </Link>
    </li>
  );
};
