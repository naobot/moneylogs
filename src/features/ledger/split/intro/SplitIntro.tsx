import { ReactNode, useEffect, useRef } from "react";
import { serverTimestamp } from "firebase/firestore";
import cx from "classnames";

import Slides, { Slide, SlidesResult } from "@/components/Slides/Slides";
import { useCurrentUser } from "@/contexts";
import { updateUserFields } from "@/hooks/useUserQuery";
import { track } from "@/utils/analytics";
import { reportError } from "@/utils/reportError";
import { isPreviewBuild } from "./splitIntroRules";
// The miniature logs, rows and notices the sublog slides draw with.
import "../../sublogs/sublogs.scss";
import "./SplitIntro.scss";

/**
 * "Split costs": what's new and how it works, in slides drawn from the app's own pieces
 * (S15, docs/design/screens/S15-split.md), with the seeded people as the examples:
 * Alice and Bob in bali 2026, and Alice lending to Mum.
 */

/** Where the slides were opened from, for analytics. */
export type SplitIntroFrom = "home" | "manage";

// ---- picture parts -------------------------------------------------------------

const Art = ({ children }: { children: ReactNode }) => (
  <div className="IntroArt" aria-hidden="true">
    {children}
  </div>
);

const Row = ({ name, amount, total }: { name: ReactNode; amount: ReactNode; total?: boolean }) => (
  <div className={cx("MiniRow", { "MiniRow--total": total })}>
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

/** The entry form's [÷], drawn as a dotted chip so it reads as something to tap. */
const Chip = ({ children }: { children: ReactNode }) => (
  <span className="SplitIntro__chip">{children}</span>
);

/** One "to settle up" row: who pays whom, and the Settle button on yours. */
const Transfer = ({ from, to, amount }: { from: string; to: string; amount: string }) => (
  <div className="SplitIntro__transfer">
    <span>
      <b>{from}</b> → <b>{to}</b>
    </span>
    <span className="MiniRow__amount">{amount}</span>
    <span className="MiniEntry__button">settle</span>
  </div>
);

// ---- the slides ----------------------------------------------------------------

/** What's new, first when the slides open by themselves on Home. */
const WELCOME_SLIDE: Slide = {
  id: "welcome",
  heading: "introducing split costs!",
  art: (
    <Art>
      <div className="IntroWelcome">
        <span className="SplitIntro__mark">÷</span>
        <div className="IntroWelcome__lines">
          <span className="IntroWelcome__new">new</span>
          <strong>split costs, settle up</strong>
          <span className="IntroArt__caption">a trip · a shared flat · lending to family</span>
        </div>
      </div>
    </Art>
  ),
  text: "A log can now keep track of who owes whom. Everyone logs what they paid, and the log works out the rest: who's owed, who owes, and the fewest payments that would square it all.",
  example: "The next few slides show how it works, with a few examples.",
};

const SPLIT_SLIDES: ReadonlyArray<Slide> = [
  {
    id: "turn-on",
    heading: "turn it on for a log",
    art: (
      <Art>
        <span className="IntroArt__caption">
          <b className="keep-case">bali 2026</b> › manage › split costs
        </span>
        <div className="MiniEntry">
          <span className="SplitIntro__switch SplitIntro__switch--on" />
          <b>split costs between members</b>
        </div>
        <div className="MiniEntry">
          <span>split from</span>
          <b>tue 1 dec</b>
        </div>
        <span className="IntroArt__caption">proportions: equal (Alice 1 · Bob 1)</span>
      </Art>
    ),
    text: "Splitting is off until someone turns it on, in the log's manage window. It counts from the day you pick, and splits equally unless you give people different proportions.",
    example: (
      <>
        <b>For example:</b> Alice and Bob turn it on for bali 2026 from the first day of the trip.
        Changing the proportions later only affects new entries; what&apos;s logged keeps its split.
      </>
    ),
  },
  {
    id: "log-what-you-paid",
    heading: "log what you paid",
    art: (
      <Art>
        <span className="IntroArt__caption">
          in <b className="keep-case">bali 2026</b>, as Alice
        </span>
        <div className="MiniEntry">
          <b>USD 120</b>
          <span>food</span>
          <span className="IntroArt__caption">seafood dinner</span>
          <span className="MiniEntry__button">add</span>
        </div>
        <Chip>[÷]</Chip>
        <Down>tap [÷] to split it another way</Down>
        <div className="SplitIntro__options">
          <span className="SplitIntro__option SplitIntro__option--on">equal</span>
          <span className="SplitIntro__option">shares</span>
          <span className="SplitIntro__option">amounts</span>
          <span className="SplitIntro__option">just mine</span>
        </div>
      </Art>
    ),
    text: "Log as usual: whoever adds an entry paid for it, and it's split the log's way. Tap [÷] in the form to split by shares or exact amounts, leave someone out, keep it just yours, or say someone else paid.",
    example: (
      <>
        <b>For example:</b> Alice pays USD 120 for dinner and logs it as usual. Split equally, Bob
        owes her USD 60. Bob&apos;s surf lesson is just his, so nobody owes anything for it.
      </>
    ),
  },
  {
    id: "balances",
    heading: "see who owes whom",
    art: (
      <Art>
        <span className="IntroArt__caption">
          <b className="keep-case">bali 2026</b> › balances
        </span>
        <div className="SplitIntro__headline">
          <strong>you&apos;re owed USD 80</strong>
          <span className="IntroArt__caption">split since tue 1 dec</span>
        </div>
        <span className="IntroArt__caption">to settle up · fewest payments</span>
        <Transfer from="Bob" to="you" amount="USD 80" />
        <span className="IntroArt__caption">everyone</span>
        <div className="MiniLog">
          <div className="MiniLog__body">
            <Row name="Alice" amount="+80" />
            <Row name="Bob" amount="−80" />
          </div>
        </div>
      </Art>
    ),
    text: "A log that splits gets a balances view, beside entries and stats. It shows where everyone stands in each currency, and the fewest payments that would settle up.",
    example: (
      <>
        <b>For example:</b> after a week of meals and scooters, Bob owes Alice USD 80. Each currency
        settles on its own; nothing is converted.
      </>
    ),
  },
  {
    id: "settle-up",
    heading: "settle up",
    art: (
      <Art>
        <span className="IntroArt__caption">record a payment</span>
        <div className="SplitIntro__options">
          <span className="SplitIntro__option SplitIntro__option--on">paid me</span>
          <span className="SplitIntro__option">I paid</span>
        </div>
        <div className="MiniEntry">
          <b>Bob</b>
          <b>USD 80</b>
          <span className="IntroArt__caption">bank transfer</span>
          <span className="MiniEntry__button">save</span>
        </div>
        <Down>both of them are all square</Down>
        <div className="MiniNotice">
          <span>
            <b>Bob&apos;s inbox:</b> Alice recorded a payment from you in bali 2026 ·{" "}
            <span className="IntroArt__caption">USD 80</span>
          </span>
        </div>
      </Art>
    ),
    text: "When someone pays you back, or you pay them, record it as a payment. Either of you can, and the other gets a notification. Part of what's owed is fine too.",
    example: (
      <>
        <b>For example:</b> Bob sends Alice USD 80 by bank transfer. She taps Settle on his row; the
        amount is already filled in.
      </>
    ),
  },
  {
    id: "people",
    heading: "people without an account",
    art: (
      <Art>
        <div className="MiniLog">
          <div className="MiniLog__head">
            <span className="keep-case">personal</span>
            <small>Alice · with Mum</small>
          </div>
          <div className="MiniLog__body">
            <Row name="you paid Mum" amount="CAD 150" />
            <Row name="Mum paid you" amount="−CAD 50" />
            <Row
              name={
                <>
                  dim sum <small>paid by Mum</small>
                </>
              }
              amount="CAD 46"
            />
            <Row name="Mum owes you" amount={<b>CAD 77</b>} total />
          </div>
        </div>
      </Art>
    ),
    text: "Add people who aren't on moneylogs by name, even in your personal log: from [÷] when you log something, or in Manage. Lend them money, or log something they paid for you. Only you and the log's members see them.",
    example: (
      <>
        <b>For example:</b> Alice lends Mum CAD 150 and gets CAD 50 back. Mum pays for dim sum, half
        each. Mum still owes Alice CAD 77.
      </>
    ),
  },
  {
    id: "spending",
    heading: "what counts as spending",
    art: (
      <Art>
        <div className="MiniLog">
          <div className="MiniLog__body">
            <Row name="a loan or payment you make" amount="counts" />
            <Row name="a payback you receive" amount="comes off" />
            <Row name="what someone paid for you" amount="0 until you pay" />
          </div>
        </div>
      </Art>
    ),
    text: "Your spending follows the cash. Money that leaves your hands counts, a payback comes off like a refund, and something a friend paid for costs you nothing until you pay them back.",
    example:
      "Stats can leave loans and paybacks out of the graphs, and the entries list can hide payments on this device.",
  },
];

/** The slides an opening shows: Home's adds the announcement first. */
const splitIntroSlides = (from: SplitIntroFrom): ReadonlyArray<Slide> =>
  from === "home" ? [WELCOME_SLIDE, ...SPLIT_SLIDES] : SPLIT_SLIDES;

// ---- the window ----------------------------------------------------------------

/**
 * The slides window. It's recorded as seen when it opens (users.tutorials.splitIntro),
 * so a reload or another device never opens it by itself again. A preview build never
 * records it (it shares the production database).
 */
export const SplitIntro = ({
  isOpen,
  from,
  onClose,
}: {
  isOpen: boolean;
  from: SplitIntroFrom;
  onClose: () => void;
}) => {
  const { user } = useCurrentUser();
  const userDocId = user?.id;
  const seen = !!user?.tutorials?.splitIntro;

  const recorded = useRef(false);
  useEffect(() => {
    if (!isOpen || !userDocId || seen || recorded.current || isPreviewBuild()) return;
    recorded.current = true;
    updateUserFields(userDocId, { "tutorials.splitIntro": serverTimestamp() }).catch(
      (err: unknown) =>
        reportError(err, { feature: "split", action: "record_split_intro", level: "warning" }),
    );
  }, [isOpen, userDocId, seen]);

  const close = (result: SlidesResult) => {
    track("split_intro", { from, result });
    onClose();
  };

  return (
    <Slides isOpen={isOpen} title="split costs" slides={splitIntroSlides(from)} onClose={close} />
  );
};

export default SplitIntro;
