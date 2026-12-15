import { ReactNode, useEffect, useRef } from "react";
import { serverTimestamp } from "firebase/firestore";
import cx from "classnames";

import Slides, { Slide, SlidesResult } from "@/components/Slides/Slides";
import { useCurrentUser } from "@/contexts";
import { updateUserFields } from "@/hooks/useUserQuery";
import { track } from "@/utils/analytics";
import { reportError } from "@/utils/reportError";
import { isPreviewBuild } from "../split/intro/splitIntroRules";
// The miniature logs, rows and entry forms the sublog slides draw with.
import "../sublogs/sublogs.scss";
import "./OneOffIntro.scss";

/**
 * "One-offs": what's new and how to use it, in slides drawn from the app's own pieces
 * (the [1×] button, the entry badges, the budget's one-off line), with Mia's new laptop
 * as the example throughout.
 */

/** Where the slides were opened from, for analytics. */
export type OneOffIntroFrom = "home" | "badge";

// ---- picture parts -------------------------------------------------------------

const Art = ({ children }: { children: ReactNode }) => (
  <div className="IntroArt" aria-hidden="true">
    {children}
  </div>
);

const Row = ({
  name,
  amount,
  hot,
  total,
}: {
  name: ReactNode;
  amount: ReactNode;
  hot?: boolean;
  total?: boolean;
}) => (
  <div className={cx("MiniRow", { "MiniRow--hot": hot, "MiniRow--total": total })}>
    <span className="MiniRow__name">{name}</span>
    <span className="MiniRow__amount">{amount}</span>
  </div>
);

const Down = ({ children }: { children: ReactNode }) => (
  <div className="IntroArt__flow">
    <span className="IntroArt__arrow">│▼</span>
    <span>{children}</span>
  </div>
);

const Meter = ({ name, used, label }: { name: ReactNode; used: number; label: ReactNode }) => (
  <div className="MiniMeter">
    <span className="MiniRow__name">{name}</span>
    <span className="MiniMeter__track">
      <span className="MiniMeter__fill" style={{ width: `${Math.round(used * 100)}%` }} />
    </span>
    <span className="MiniRow__amount">{label}</span>
  </div>
);

/** The form's "one-off ?" beside the date, or the list's bare 1× after the note. */
const Badge = ({ icon }: { icon?: boolean }) => (
  <span className={cx("OneOffIntro__badge", { "OneOffIntro__badge--icon": icon })}>
    {icon ? "1×" : "one-off ?"}
  </span>
);

// ---- the slides ----------------------------------------------------------------

/** What's new, first when the slides open by themselves on Home. */
const WELCOME_SLIDE: Slide = {
  id: "welcome",
  heading: "introducing one-offs!",
  art: (
    <Art>
      <div className="IntroWelcome">
        <span className="OneOffIntro__mark">1×</span>
        <div className="IntroWelcome__lines">
          <span className="IntroWelcome__new">new</span>
          <strong>one-offs</strong>
          <span className="IntroArt__caption">a new laptop · a flight home · a wedding gift</span>
        </div>
      </div>
    </Art>
  ),
  text: "Some buys say nothing about your habits. If you like, you can now mark one as a one-off: it still counts in your totals, but not against your budget.",
  example: "Whether you use them is up to you. The next few slides show how they work.",
};

const ONE_OFF_SLIDES: ReadonlyArray<Slide> = [
  {
    id: "mark-it",
    heading: "mark it when you log it",
    art: (
      <Art>
        <span className="IntroArt__caption">
          in <b className="keep-case">personal</b>, adding an entry
        </span>
        <div className="MiniEntry">
          <span>tue 15 dec</span>
          <Badge />
        </div>
        <div className="MiniEntry">
          <b>$1,400</b>
          <span>shopping</span>
          <span className="IntroArt__caption">new laptop</span>
          <span className="MiniEntry__button">add</span>
        </div>
        <div className="OneOffIntro__folds">
          <span className="OneOffIntro__fold">[↻]</span>
          <span className="OneOffIntro__fold">[-]</span>
          <span className="OneOffIntro__fold OneOffIntro__fold--on">[1×]</span>
        </div>
      </Art>
    ),
    text: "To make an entry a one-off, tap [1×] beside [↻] and [-] when you add it, or beside Save when you edit an entry later. A “one-off” badge appears beside the date; tap [1×] again to undo.",
    example: (
      <>
        <b>For example:</b> Mia&apos;s laptop dies, and she buys a new one for $1,400. She logs it
        under shopping, as usual, and taps [1×].
      </>
    ),
  },
  {
    id: "budget",
    heading: "counted, just not budgeted",
    art: (
      <Art>
        <div className="MiniLog">
          <div className="MiniLog__head">
            <span className="keep-case">personal</span>
            <small>budget · dec</small>
          </div>
          <div className="MiniLog__body">
            <Meter name="this month" used={0.62} label="62% of $2,000" />
            <ul className="OneOffIntro__lines IntroArt__caption">
              <li>One-offs: $1,400, not in the budget.</li>
            </ul>
          </div>
        </div>
        <Down>and in the categories</Down>
        <div className="MiniLog">
          <div className="MiniLog__body">
            <Meter name="shopping" used={0.6} label="$120 of $200" />
            <span className="IntroArt__caption">+$1,400 one-off</span>
          </div>
        </div>
      </Art>
    ),
    text: "Totals still include a one-off. Your budget, its over-budget alerts and the buddy's read on your month leave it out. The budget lists the month's one-offs on their own line, and each category notes its own.",
    example: (
      <>
        <b>For example:</b> Mia&apos;s shopping budget is $200. The laptop doesn&apos;t blow it:
        shopping shows $120 of $200, with “+$1,400 one-off” beside it.
      </>
    ),
  },
  {
    id: "list-and-stats",
    heading: "in the list and in stats",
    art: (
      <Art>
        <div>
          <div className="MiniDay">
            <span>tue 15 dec</span>
            <span>$1,446</span>
          </div>
          <div className="MiniLog">
            <div className="MiniLog__body">
              <Row
                name={
                  <>
                    food <small>groceries</small>
                  </>
                }
                amount="$46"
              />
              <Row
                name={
                  <>
                    shopping <small>new laptop</small> <Badge icon />
                  </>
                }
                amount="$1,400"
                hot
              />
            </div>
          </div>
        </div>
        <Down>stats › the switch above the graphs</Down>
        <div className="MiniEntry">
          <span className="OneOffIntro__switch" />
          <span>fixed costs &amp; one-offs in graphs</span>
        </div>
      </Art>
    ),
    text: "In the entries list, a 1× after the note marks a one-off; tap it for a reminder of what it means. Stats graphs leave one-offs out, along with fixed costs, until you switch them in.",
    example: (
      <>
        <b>For example:</b> Mia&apos;s spending graph for December shows her everyday pattern,
        without a $1,400 spike in the middle of it.
      </>
    ),
  },
  {
    id: "your-call",
    heading: "your call",
    art: (
      <Art>
        <div className="MiniChoice">
          <b>a strict budget</b>
          <small>never tap [1×]: everything counts, as before</small>
        </div>
        <div className="MiniChoice">
          <b>room for the rare exception</b>
          <small>[1×] for a buy like these, in plain view</small>
        </div>
        <div className="MiniLog">
          <div className="MiniLog__body">
            <Row name="a new laptop, once in years" amount="one-off" />
            <Row name="a flight home for a wedding" amount="one-off" />
            <Row name="eating out more than usual" amount="just spending" />
          </div>
        </div>
      </Art>
    ),
    text: "One-offs are optional. If you'd rather every purchase count against your budget, leave [1×] alone and nothing changes. If you do use them, every one-off stays in plain view: anything that comes back every month is a habit, and your budget should know about it.",
    example: (
      <>
        <b>For example:</b> Mia saves one-offs for the rare buy like her laptop. Her friend Sam
        keeps a strict budget and never uses them.
      </>
    ),
  },
];

// ---- the window ----------------------------------------------------------------

/**
 * The slides window. It's recorded as seen when it opens (users.tutorials.oneOffIntro),
 * so a reload or another device never opens it by itself again. A preview build never
 * records it (it shares the production database).
 */
export const OneOffIntro = ({
  isOpen,
  from,
  onClose,
}: {
  isOpen: boolean;
  from: OneOffIntroFrom;
  onClose: () => void;
}) => {
  const { user } = useCurrentUser();
  const userDocId = user?.id;
  const seen = !!user?.tutorials?.oneOffIntro;

  const recorded = useRef(false);
  useEffect(() => {
    if (!isOpen || !userDocId || seen || recorded.current || isPreviewBuild()) return;
    recorded.current = true;
    updateUserFields(userDocId, { "tutorials.oneOffIntro": serverTimestamp() }).catch(
      (err: unknown) =>
        reportError(err, {
          feature: "ledger_entry",
          action: "record_one_off_intro",
          level: "warning",
        }),
    );
  }, [isOpen, userDocId, seen]);

  const close = (result: SlidesResult) => {
    track("one_off_intro", { from, result });
    onClose();
  };

  return (
    <Slides
      isOpen={isOpen}
      title="one-offs"
      slides={from === "home" ? [WELCOME_SLIDE, ...ONE_OFF_SLIDES] : ONE_OFF_SLIDES}
      onClose={close}
    />
  );
};

export default OneOffIntro;
