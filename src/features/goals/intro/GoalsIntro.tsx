import { ReactNode, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { serverTimestamp } from "firebase/firestore";
import cx from "classnames";

import Avatar from "@/components/Avatar";
import Icon from "@/components/Icon";
import Slides, { Slide, SlidesResult } from "@/components/Slides/Slides";
import { useCurrentUser } from "@/contexts";
import { MOODS } from "@/features/circles/circleFeed";
import { isPreviewBuild } from "@/features/ledger/split/intro/splitIntroRules";
import { isNewYearCopy } from "./goalsIntroRules";
import { updateUserFields } from "@/hooks/useUserQuery";
import { track } from "@/utils/analytics";
import { reportError } from "@/utils/reportError";
// The miniature logs, rows and welcome card the other intros draw with.
import "@/features/ledger/sublogs/sublogs.scss";
// The real goal rows and circle members, drawn small.
import "../Goals.scss";
import "@/features/circles/Circles.scss";
import "./GoalsIntro.scss";

/**
 * "Goals": what's new and how to use it, in slides drawn from the app's own pieces (goal
 * rows with their meter and pace tick, a circle's members with their moods), with Mia's
 * eating out as the example throughout. Until the end of January 2027 (see isNewYearCopy)
 * the copy ties in with the new year, with Mia's examples in January; after that it's the
 * plain copy, with her examples in December.
 */

/** Where the slides were opened from, for analytics. */
export type GoalsIntroFrom = "home";

// ---- picture parts -------------------------------------------------------------

const Art = ({ children }: { children: ReactNode }) => (
  <div className="IntroArt" aria-hidden="true">
    {children}
  </div>
);

/** A goal row as /goals draws it: sentence and %, a meter with today's pace, a detail. */
const Goal = ({
  sentence,
  pct,
  pace,
  detail,
  over,
}: {
  sentence: ReactNode;
  pct: number;
  pace: number;
  detail: ReactNode;
  over?: boolean;
}) => (
  <div className={cx("GoalRow GoalsIntro__goal", { "GoalRow--over": over })}>
    <span className="GoalRow__top">
      <strong className="GoalRow__sentence">{sentence}</strong>
      <span className={cx("GoalRow__pct", { "GoalRow__pct--over": over })}>{pct}%</span>
    </span>
    <span className={cx("GoalRow__track", { "GoalRow__track--over": over })}>
      <span className="GoalRow__fill" style={{ width: `${Math.min(100, pct)}%` }} />
      <span className="GoalRow__pace" style={{ left: `${pace}%` }} />
    </span>
    <span className="GoalRow__detail">{detail}</span>
  </div>
);

/** A circle member as the circle page draws them: mood bubble, avatar, label, meter. */
const Member = ({
  name,
  label,
  pct,
  mood,
  words,
  over,
}: {
  name: string;
  label: string;
  pct: number;
  mood?: keyof typeof MOODS;
  words: string;
  over?: boolean;
}) => (
  <div className={cx("CircleMember GoalsIntro__member", { "CircleMember--over": over })}>
    <span className="CircleMember__who">
      <span className={cx("CircleMember__bubble", { "CircleMember__bubble--empty": !mood })}>
        {mood ? MOODS[mood].face : ""}
      </span>
      <Avatar name={name} size={30} />
    </span>
    <span className="CircleMember__body">
      <span className="CircleMember__top">
        <span className="CircleMember__name">
          <strong>{name}</strong> · {label}
        </span>
        <span className={cx("GoalRow__pct", { "GoalRow__pct--over": over })}>{pct}%</span>
      </span>
      <span className={cx("GoalRow__track", { "GoalRow__track--over": over })}>
        <span className="GoalRow__fill" style={{ width: `${Math.min(100, pct)}%` }} />
        <span className="GoalRow__pace" style={{ left: "55%" }} />
      </span>
      <span className="GoalRow__detail">{words}</span>
    </span>
  </div>
);

// ---- the slides ----------------------------------------------------------------

const welcomeSlide = (newYear: boolean): Slide => ({
  id: "welcome",
  heading: newYear ? "new year, new goals!" : "introducing goals!",
  art: (
    <Art>
      <div className="IntroWelcome">
        <span className="GoalsIntro__mark">
          <Icon type="goal" size={44} />
        </span>
        <div className="IntroWelcome__lines">
          <span className="IntroWelcome__new">new</span>
          <strong>goals</strong>
          <span className="IntroArt__caption">
            {newYear
              ? "eating out under $240 in january · spend 80% of december · no taxis this month"
              : "eating out under $240 in december · spend 80% of last month · no taxis this month"}
          </span>
        </div>
      </div>
    </Art>
  ),
  text: `${newYear ? "A new year can be a good moment to set yourself a goal or two. " : ""}A goal is a one-time spending target on one of your logs: a limit for a set stretch of days. Unlike a budget, it doesn't repeat: when the days are up, it's met or missed. You can also take one on with friends, in a goal circle.`,
  example: `Goals are optional, and yours alone${newYear ? ": no resolutions required" : ""}. The next few slides show how they work.`,
});

const goalsSlides = (newYear: boolean): ReadonlyArray<Slide> => [
  {
    id: "set-one",
    heading: "set one up",
    art: (
      <Art>
        <span className="IntroArt__caption">goals › + new goal</span>
        <div className="MiniChoice GoalsIntro__choice">
          <b>log</b>
          <small className="keep-case">personal</small>
        </div>
        <div className="MiniChoice GoalsIntro__choice">
          <b>what counts</b>
          <small>everything · some categories · a keyword</small>
        </div>
        <div className="MiniChoice GoalsIntro__choice">
          <b>when</b>
          <small>a month · a few weeks · the rest of the year</small>
        </div>
        <div className="MiniChoice MiniChoice--on GoalsIntro__choice">
          <b>the limit</b>
          <small>an amount, or a % of an earlier month</small>
        </div>
      </Art>
    ),
    text: "Goals are in the menu and on Home. “+ new goal” asks which log, what counts (everything, some categories, or entries matching a keyword, as in search), which days, and the limit.",
    example: (
      <>
        <b>For example:</b>{" "}
        {newYear
          ? "Mia spent $300 eating out over the holidays. For January she sets “eating out, 80% of december”: a $240 limit, a gentle start to the year."
          : "Mia spent $300 eating out in November. For December she sets “eating out, 80% of november”: a $240 limit."}
      </>
    ),
  },
  {
    id: "how-its-going",
    heading: "how it's going",
    art: (
      <Art>
        <Goal
          sentence="eating out under $240"
          pct={42}
          pace={55}
          detail="$101 of $240 · on track · 14 days left"
        />
        <Goal
          sentence="taxis under $40"
          pct={70}
          pace={55}
          detail="$28 of $40 · ahead of pace · 14 days left"
        />
      </Art>
    ),
    text: "Each goal fills a meter towards its limit. The tick marks how much of the time has gone: under it you're on track, past it you're ahead of pace, and over the limit, it says by how much. When the days are up, you hear whether you made it.",
    example: (
      <>
        <b>For example:</b> halfway through {newYear ? "January" : "December"}, Mia&apos;s eating
        out sits under the tick. Her taxis are past it, so she walks home a few times.
      </>
    ),
  },
  {
    id: "circles",
    heading: "goal circles",
    art: (
      <Art>
        <span className="IntroArt__caption">
          <b className="keep-case">{newYear ? "january, gently" : "december, gently"}</b> · sundays
        </span>
        <Member name="Mia" label="less eating out" pct={42} mood="good" words="on track" />
        <Member name="Sam" label="no taxis" pct={63} mood="wobbly" words="ahead of pace" />
      </Art>
    ),
    text: "In a circle, a few friends each bring their own goal for the same days. You see each other's %, how it's going and a few chosen words, never amounts, logs or what counts. Check in daily or weekly with a face, and talk and cheer each other on.",
    example: (
      <>
        <b>For example:</b> Mia starts “{newYear ? "january" : "december"}, gently” with Sam and
        Kai, with check-ins on sundays. Sam&apos;s goal is about taxis; nobody sees what he&apos;s
        spent.
      </>
    ),
  },
  {
    id: "your-call",
    heading: "your call",
    art: (
      <Art>
        <div className="MiniChoice GoalsIntro__choice">
          <b>just budgets</b>
          <small>never set a goal: nothing changes</small>
        </div>
        <div className="MiniChoice GoalsIntro__choice">
          <b>a goal now and then</b>
          <small>for a month you want to go easier</small>
        </div>
        <div className="MiniChoice GoalsIntro__choice">
          <b>with friends</b>
          <small>a circle, for the company</small>
        </div>
      </Art>
    ),
    text: "Goals are optional. They sit beside your budgets and change nothing in them, and leaving them alone is just as fine. A goal is private unless you bring it to a circle, and even then the others only see your % and your words.",
    example: (
      <>
        <b>For example:</b>{" "}
        {newYear
          ? "Mia starts the year with a goal and sets one for the odd month after. Kai skips the resolutions and only joins circles when friends ask."
          : "Mia sets a goal for the odd month she wants to go easier. Kai only joins circles when friends ask."}
      </>
    ),
  },
];

// ---- the window ----------------------------------------------------------------

/**
 * The slides window. It's recorded as seen when it opens (users.tutorials.goalsIntro), so
 * a reload or another device never opens it by itself again. A preview build never
 * records it (it shares the production database). The last slide offers "Set a goal".
 */
export const GoalsIntro = ({
  isOpen,
  from,
  onClose,
  newYear = isNewYearCopy(),
}: {
  isOpen: boolean;
  from: GoalsIntroFrom;
  onClose: () => void;
  /** The new-year copy (by default until the end of January 2027); tests pin it. */
  newYear?: boolean;
}) => {
  const { user } = useCurrentUser();
  const navigate = useNavigate();
  const userDocId = user?.id;
  const seen = !!user?.tutorials?.goalsIntro;

  const recorded = useRef(false);
  useEffect(() => {
    if (!isOpen || !userDocId || seen || recorded.current || isPreviewBuild()) return;
    recorded.current = true;
    updateUserFields(userDocId, { "tutorials.goalsIntro": serverTimestamp() }).catch(
      (err: unknown) =>
        reportError(err, { feature: "goals", action: "record_goals_intro", level: "warning" }),
    );
  }, [isOpen, userDocId, seen]);

  const close = (result: SlidesResult) => {
    track("goals_intro", { from, result });
    onClose();
  };

  // Slides closes first (recorded as finished), then this opens the new-goal wizard.
  const start = () => void navigate("/goals?new");

  return (
    <Slides
      isOpen={isOpen}
      title="goals"
      slides={[welcomeSlide(newYear), ...goalsSlides(newYear)]}
      onClose={close}
      action={{ text: "Set a goal", onClick: start }}
    />
  );
};

export default GoalsIntro;
