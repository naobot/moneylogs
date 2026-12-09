import { useCallback, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import Button from "@/components/Button";
import FreshNotice, { FreshCard } from "@/components/FreshNotice";
import TextButton from "@/components/TextButton";
import { useCurrentUser } from "@/contexts";
import { useMonthEntryCount } from "@/hooks/useMonthEntryCount";
import { saveMonthReview, useMonthReview } from "@/hooks/useMonthReview";
import { Ledger } from "@/types/ledger";
import { track } from "@/utils/analytics";
import { monthKeyOf, todayInTz } from "@/utils/ledger";
import { ledgerPeriodPath } from "@/utils/ledgerPeriods";
import { daySeed } from "./buddyMood";
import { buddyReviewComment } from "./buddyComments";
import { BUDDY_ALERTS_ID, buddyAlertFinds, findAlertText, MAX_REVIEW_ALERTS } from "./alertFinds";
import { FACES, pick } from "./faces";
import KnickKnackReveal from "./knickknacks/KnickKnackReveal";
import { KnickKnackFind, useUnseenFinds } from "./knickknacks/useUnseenFinds";
import {
  canSnooze,
  MonthReviewState,
  monthName,
  reviewedMonth,
  shouldPrompt,
  tomorrowOf,
} from "./monthReview";

import "./BuddyAlerts.scss";

type AlertLedger = Pick<Ledger, "id" | "title">;

/**
 * What the budget buddies are waiting to tell you, as a banner right under the page's
 * striped title bar: on home, and on the page of a log you track. Two kinds:
 * - finds it hasn't shown you yet: one row ("your budget buddy has something to show
 *   you ›") that opens the reveal pop-up, stepping through them. Home shows every find
 *   (from any log or none); a log's page only that log's (catalog `fromLog`).
 * - the month-start review (1st to 3rd, for a log whose last month had entries): one card
 *   per log with the buddy's question and its answers. On home each names its log, and
 *   "let's look" opens that log's last month.
 * Alerts never open the buddy's speech bubble by themselves; it still talks when clicked.
 * Untracked logs never come here: callers pass tracked logs only.
 */
export const BuddyAlerts = ({
  ledgers,
  scope,
}: {
  /** The tracked logs whose month review may be due (just this one, on a log's page). */
  ledgers: ReadonlyArray<AlertLedger>;
  /** Home names each alert's log and shows every find; a log's page only its own. */
  scope: "home" | "log";
}) => {
  const { user } = useCurrentUser();
  const unseen = useUnseenFinds(user?.id);
  const today = todayInTz(user?.timezone);
  const finds = buddyAlertFinds(unseen, scope === "home" ? null : ledgers[0]?.id);
  // The reveal's queue, snapshotted on opening: finds leave `finds` as they're marked seen.
  const [reveal, setReveal] = useState<{ queue: KnickKnackFind[]; at: number } | null>(null);
  const reviewMonth = reviewedMonth(today);
  // A link to #buddy-news (an achievement's knick-knack): bring the banner into view once
  // the finds are in, which may be after arriving, and again if followed while already here.
  const { hash, key } = useLocation();
  const linked = scope === "home" && hash === `#${BUDDY_ALERTS_ID}`;
  const hasFinds = finds.length > 0;
  useEffect(() => {
    if (linked && hasFinds) {
      document.getElementById(BUDDY_ALERTS_ID)?.scrollIntoView?.({ block: "start" });
    }
  }, [linked, hasFinds, key]);
  // The logs whose review is due, as each card finds out. Home shows the first few of
  // those, in the logs' order: capping before knowing would hide a due one behind logs
  // with nothing to ask.
  const [due, setDue] = useState<ReadonlySet<string>>(new Set());
  const onDue = useCallback((id: string, isDue: boolean) => {
    setDue((prev) => {
      if (prev.has(id) === isDue) return prev;
      const next = new Set(prev);
      if (isDue) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);
  const shown = new Set(
    ledgers
      .filter((l) => due.has(l.id))
      .slice(0, MAX_REVIEW_ALERTS)
      .map((l) => l.id),
  );

  return (
    <>
      <div
        id={scope === "home" ? BUDDY_ALERTS_ID : undefined}
        className="BuddyAlerts"
        role="region"
        aria-label="Budget buddy"
      >
        {finds.length > 0 && (
          <FreshNotice
            className="BuddyAlerts__find keep-case"
            onClick={() => {
              track("buddy_alert", { kind: "find", from: scope });
              setReveal({ queue: finds, at: 0 });
            }}
          >
            {findAlertText(finds.length)}
          </FreshNotice>
        )}
        {reviewMonth &&
          ledgers.map((ledger) => (
            <ReviewAlert
              key={ledger.id}
              ledger={ledger}
              today={today}
              month={reviewMonth}
              scope={scope}
              shown={shown.has(ledger.id)}
              onDue={onDue}
            />
          ))}
      </div>
      {reveal && user?.id && (
        <KnickKnackReveal
          userDocId={user.id}
          find={reveal.queue[reveal.at]}
          remaining={reveal.queue.length - reveal.at - 1}
          onNext={() => setReveal({ ...reveal, at: reveal.at + 1 })}
          onClose={() => setReveal(null)}
        />
      )}
    </>
  );
};

/**
 * One log's month-start review, while it's due: the buddy's question, "let's look" (opens
 * last month's stats, where the review card asks about budgets), "ask me tomorrow" and
 * "not this month". Nothing until the answer so far and last month's entries are in.
 */
const ReviewAlert = ({
  ledger,
  today,
  month,
  scope,
  shown,
  onDue,
}: {
  ledger: AlertLedger;
  today: string;
  month: string;
  scope: "home" | "log";
  /** Whether it's among the due reviews the banner has room for. */
  shown: boolean;
  /** Tells the banner whether this log's review is due. */
  onDue: (ledgerId: string, due: boolean) => void;
}) => {
  const named = scope === "home";
  const { user } = useCurrentUser();
  const navigate = useNavigate();
  const review = useMonthReview(user?.id, ledger.id, month);
  // Last month is over: one read, not a listener.
  const entries = useMonthEntryCount(ledger.id, month);
  const due = review.isLoaded && (entries ?? 0) > 0 && shouldPrompt(review.state, today);
  useEffect(() => {
    onDue(ledger.id, due);
  }, [onDue, ledger.id, due]);
  // Gone (unmounted, or the window closed): no longer due.
  useEffect(() => () => onDue(ledger.id, false), [onDue, ledger.id]);
  if (!due || !shown) return null;

  const seed = daySeed(ledger.id, today);
  const answer = (next: MonthReviewState, action: "start" | "snooze" | "dismiss") => {
    track("month_review", { action });
    track("buddy_alert", { kind: "review", from: scope });
    if (!user?.id) return;
    // A failed save only means it may ask again (reported in saveMonthReview).
    saveMonthReview(user.id, ledger.id, month, next).catch(() => undefined);
    if (action === "start") {
      void navigate(
        ledgerPeriodPath(ledger.id, "stats", { kind: "month", key: month }, monthKeyOf(today)),
      );
    }
  };

  return (
    <FreshCard
      className="BuddyAlerts__review"
      aria-label={named ? `Budget buddy, ${ledger.title}` : "Budget buddy"}
    >
      <p className="BuddyAlerts__line keep-case">
        <span className="BuddyAlerts__face" aria-hidden="true">
          {pick(FACES.happy.click, seed)}
        </span>
        <span>
          {named && <strong className="BuddyAlerts__log">{ledger.title}: </strong>}
          {buddyReviewComment(monthName(month), { asleep: false, seed })}
        </span>
      </p>
      <div className="BuddyAlerts__actions">
        {/* One main action; the ways out are quiet (Action weight, 2026-11). */}
        <Button
          text="let's look"
          variant="primary"
          size="sm"
          onClick={() => answer({ status: "reviewing" }, "start")}
        />
        {canSnooze(today) && (
          <TextButton
            onClick={() => answer({ status: "snoozed", snoozedUntil: tomorrowOf(today) }, "snooze")}
          >
            ask me tomorrow
          </TextButton>
        )}
        <TextButton onClick={() => answer({ status: "dismissed" }, "dismiss")}>
          not this month
        </TextButton>
      </div>
    </FreshCard>
  );
};

export default BuddyAlerts;
