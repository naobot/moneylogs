import { useCallback, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import Button from "@/components/Button";
import Modal from "@/components/Modal";
import TitleBar from "@/components/TitleBar";
import { LoadingDots } from "@/components/LoadingDots";
import { useCurrentUser } from "@/contexts";
import {
  CircleInvitePreview,
  useCircle,
  useCircleActions,
  useCircleInvitePreview,
  useCircleMembers,
  useCircleMessages,
  useCircleTalk,
  useCirclesAndInvites,
  useMyCircleInvites,
  goalArg,
} from "@/hooks/useCircles";
import { useGoals } from "@/hooks/useGoals";
import { MAX_OPEN_GOALS } from "../../../functions/src/goalPlan";
import { useGetMyLedgers } from "@/hooks/useGetMyLedgers";
import { useReadCircleNotes } from "@/hooks/useNotifications";
import { useBlocks } from "@/features/moderation/useBlocks";
import { useNow } from "@/hooks/useNow";
import { profileName, useProfile, useProfiles } from "@/hooks/useProfiles";
import { useToastContext } from "@/hooks/useToastContext";
import type { Circle } from "@/types/circle";
import type { Ledger } from "@/types/ledger";
import { isArchived } from "@/utils/archivedLogs";
import { useDateFormat } from "@/utils/dateFormat";
import { goalSentence, periodLabel } from "@/utils/goals";
import { todayInTz } from "@/utils/ledger";
import { personalLedgerId } from "@/utils/personalLedger";
import { reportError } from "@/utils/reportError";
import { ImageValidationError } from "@/hooks/useImageUpload";
import { CirclePageView } from "./CirclePage";
import { CircleSheet, CircleSheets } from "./CircleSheets";
import { CircleWizard, CircleWizardResult } from "./CircleWizard";
import { circleErrorReason, circleErrorText } from "./circleErrors";
import { circlePhase, rhythmLabel } from "./circleWords";

import "./Circles.scss";

/**
 * /c/:circleId: the circle for its members; for someone invited, what it is and who's in
 * it, with "join with a goal"; for anyone else, a line saying it isn't open to them.
 */
export const CircleRoute = ({ circleId }: { circleId: string }) => {
  const { user } = useCurrentUser();
  const state = useCircle(circleId);
  const invites = useMyCircleInvites(state.status === "closed" ? user?.userId : undefined);
  const invited = invites.data.some((i) => i.circleId === circleId);

  if (state.status === "loading" || (state.status === "closed" && invites.isLoading)) {
    return (
      <div className="Window CirclePage">
        <p className="CircleTalk__empty">
          loading
          <LoadingDots label="" />
        </p>
      </div>
    );
  }
  if (state.status === "ready") return <MemberView circle={state.circle} />;
  if (invited) return <InvitedView circleId={circleId} />;
  return <ClosedView />;
};

const ClosedView = () => (
  <div className="Window CirclePage">
    <TitleBar title="circle" />
    <div className="CirclePage__closed">
      <p>This circle isn't open to you: you've left it, it's been closed, or the link is wrong.</p>
      <Button text="to my goals" to="/goals" variant="secondary" />
    </div>
  </div>
);

const useToday = () => {
  const { user } = useCurrentUser();
  const now = useNow();
  return { today: todayInTz(user?.timezone, now.valueOf()), timezone: user?.timezone };
};

/**
 * What a circle goal can be: the person's open logs (and which to suggest first) for a
 * new one, or one of their open goals; and whether they're at the most open goals.
 */
const useGoalLedgers = () => {
  const { user } = useCurrentUser();
  const { ledgers, isLoading } = useGetMyLedgers();
  const { open, isLoading: goalsLoading } = useGoals(user?.id);
  const { circles } = useCirclesAndInvites();
  const choosable: Ledger[] = ledgers.filter((l) => !isArchived(user, l.id));
  const personal = user ? personalLedgerId(user.userId) : undefined;
  return {
    ledgers: choosable,
    isLoading: isLoading || goalsLoading,
    defaultLedgerId: choosable.some((l) => l.id === personal) ? personal : undefined,
    goals: open,
    goalLedgers: ledgers,
    goalsFull: open.length >= MAX_OPEN_GOALS,
    circleTitle: (id: string) => circles.find((c) => c.id === id)?.title,
  };
};

const MemberView = ({ circle }: { circle: Circle }) => {
  const { user } = useCurrentUser();
  const navigate = useNavigate();
  const { showToast } = useToastContext();
  const { today, timezone } = useToday();
  const me = useMemo(
    () => ({ uid: user?.userId ?? "", userDocId: user?.id ?? "" }),
    [user?.userId, user?.id],
  );
  const members = useCircleMembers(circle.id);
  const messages = useCircleMessages(circle.id);
  const profiles = useProfiles(circle.members);
  const talk = useCircleTalk(circle.id, me);
  const actions = useCircleActions();
  const blocks = useBlocks();
  const [sheet, setSheet] = useState<CircleSheet | null>(null);
  const close = useCallback(() => setSheet(null), []);
  const nameOf = (id: string) => (id === me.userDocId ? "you" : (profileName(profiles, id) ?? "…"));
  const mine = members.data.find((m) => m.userDocId === me.userDocId);
  const myLabel = mine?.label ?? "";
  // Your goal in it, for the line under your row: from your own goals, never the circle.
  const { goals } = useGoals(user?.id);
  const { ledgers: myLedgers } = useGetMyLedgers();
  const myGoalDoc = mine ? goals.find((g) => g.id === mine.goalId) : undefined;
  const myGoal = myGoalDoc && {
    sentence: goalSentence(
      myGoalDoc,
      myLedgers.find((l) => l.id === myGoalDoc.ledgerId)?.categories ?? [],
      today,
    ),
    to: myGoalDoc.result ? "/goals" : `/goals?goal=${encodeURIComponent(myGoalDoc.id)}`,
  };

  // Looking at the circle reads its talk and check-in notes as they come.
  useReadCircleNotes(me.userDocId, circle.id);

  /** Runs it, telling you if it failed (a photo that won't do, in its own words). */
  const attempt =
    (action: string, failed: string, done?: () => void) =>
    async (run: () => Promise<unknown>): Promise<boolean> => {
      try {
        await run();
        done?.();
        return true;
      } catch (err) {
        if (err instanceof ImageValidationError) {
          showToast(err.message);
        } else {
          reportError(err, { feature: "circles", action });
          showToast(failed);
        }
        return false;
      }
    };

  const busy =
    talk.say.isLoading ||
    talk.removeMessage.isLoading ||
    talk.setLabel.isLoading ||
    talk.setMuted.isLoading ||
    actions.leaveCircle.isLoading ||
    actions.inviteToCircle.isLoading ||
    actions.renameCircle.isLoading;

  return (
    <>
      <CirclePageView
        circle={circle}
        members={members.data}
        messages={messages.isSuccess || messages.isError ? messages.data : undefined}
        profiles={profiles}
        me={me}
        today={today}
        timezone={timezone}
        busy={busy}
        onSay={(what) =>
          attempt("say", "Couldn't send that. Try again in a moment.")(() => talk.say.mutate(what))
        }
        onReact={(messageId, reaction) =>
          void attempt(
            "react",
            "Couldn't react. Try again in a moment.",
          )(() => talk.react.mutate({ messageId, reaction }))
        }
        onOpenMessage={(message) => setSheet({ kind: "message", message })}
        onOpenMenu={() => setSheet({ kind: "menu" })}
        onCheer={(to) => setSheet({ kind: "cheer", to })}
        isBlocked={blocks.has}
        myGoal={myGoal}
      />
      {sheet && (
        <CircleSheets
          sheet={sheet}
          circle={circle}
          me={me}
          myLabel={myLabel}
          muted={mine?.muted === true}
          running={circlePhase(circle.period, today) === "running"}
          myGoalId={myGoalDoc && !myGoalDoc.result ? myGoalDoc.id : undefined}
          nameOf={nameOf}
          busy={busy}
          onClose={close}
          onOpen={setSheet}
          onReact={(messageId, reaction) =>
            void attempt(
              "react",
              "Couldn't react. Try again in a moment.",
            )(() => talk.react.mutate({ messageId, reaction }))
          }
          onDelete={(message) =>
            void attempt(
              "delete_message",
              "Couldn't delete it. Try again in a moment.",
              close,
            )(() =>
              talk.removeMessage.mutate({ messageId: message.id, photoPath: message.image?.path }),
            )
          }
          onCheer={(cheer, to) =>
            void attempt(
              "cheer",
              "Couldn't send the cheer. Try again in a moment.",
              close,
            )(() => talk.say.mutate({ kind: "cheer", cheer, to }))
          }
          onInvite={(friendIds) =>
            void attempt("invite", "Couldn't send the invites. Try again in a moment.", () => {
              close();
              showToast(
                `Invited ${friendIds.length === 1 ? "one friend" : `${friendIds.length} friends`}.`,
              );
            })(() => actions.inviteToCircle.mutate({ circleId: circle.id, friendIds }))
          }
          onLabel={(label) =>
            void attempt(
              "label",
              "Couldn't save the label. Try again in a moment.",
              close,
            )(() => talk.setLabel.mutate(label))
          }
          onRename={(title) =>
            void attempt(
              "rename",
              "Couldn't rename it. Try again in a moment.",
              close,
            )(() => actions.renameCircle.mutate({ circleId: circle.id, title }))
          }
          onLeave={() =>
            void attempt(
              "leave",
              "Couldn't leave the circle. Try again in a moment.",
              () => void navigate("/goals"),
            )(() => actions.leaveCircle.mutate(circle.id))
          }
          onMute={(muted) =>
            void attempt("mute", "Couldn't change that. Try again in a moment.", () =>
              showToast(
                muted ? "Muted: no notes about the talk or the evening reminder." : "Unmuted.",
                "success",
              ),
            )(() => talk.setMuted.mutate(muted))
          }
        />
      )}
    </>
  );
};

const InvitedView = ({ circleId }: { circleId: string }) => {
  const preview = useCircleInvitePreview(circleId, true);
  const { today } = useToday();
  const navigate = useNavigate();
  const { showToast } = useToastContext();
  const { declineInvite } = useCircleActions();
  const [joining, setJoining] = useState(false);

  if (preview === undefined) {
    return (
      <div className="Window CirclePage">
        <p className="CircleTalk__empty">
          loading
          <LoadingDots label="" />
        </p>
      </div>
    );
  }
  if (preview === null) return <ClosedView />;

  const decline = async () => {
    try {
      await declineInvite.mutate(circleId);
      void navigate("/goals");
    } catch (err) {
      reportError(err, { feature: "circles", action: "decline" });
      showToast("Couldn't turn it down. Try again in a moment.");
    }
  };

  return (
    <>
      <CircleInviteView
        preview={preview}
        today={today}
        busy={declineInvite.isLoading}
        onJoin={() => setJoining(true)}
        onDecline={decline}
      />
      {joining && (
        <JoinSheet
          circleId={circleId}
          preview={preview}
          today={today}
          onClose={() => setJoining(false)}
        />
      )}
    </>
  );
};

/** An invite, before joining (mockups: CircleJoin): who asked, the days, who's in it. */
export const CircleInviteView = ({
  preview,
  today,
  busy,
  onJoin,
  onDecline,
}: {
  preview: CircleInvitePreview;
  today: string;
  busy?: boolean;
  onJoin: () => void;
  onDecline: () => void;
}) => {
  const { prefs } = useDateFormat();
  return (
    <div className="Window CirclePage CircleInvite">
      <TitleBar
        title={<span className="keep-case">{preview.title}</span>}
        titleText={preview.title}
      />
      <p className="CircleInvite__lead">
        <strong>{preview.invitedByName || "A friend"}</strong> asked you into a goal circle.
      </p>
      <dl className="GoalWizard__review">
        <div className="GoalWizard__reviewRow">
          <dt>when</dt>
          <dd>{periodLabel(preview.period, today, prefs)}</dd>
        </div>
        <div className="GoalWizard__reviewRow">
          <dt>check-ins</dt>
          <dd>{rhythmLabel(preview.rhythm, preview.weekday)}</dd>
        </div>
      </dl>
      <h2 className="CircleInvite__heading">in it · {preview.members.length}</h2>
      <ul className="CircleInvite__members">
        {preview.members.map((m) => (
          <li key={m.userDocId}>
            <strong>{m.name || "someone"}</strong>
            {m.label && (
              <>
                {" · "}
                <span className="keep-case">{m.label}</span>
              </>
            )}
          </li>
        ))}
      </ul>
      <p className="CircleInvite__how">
        You join with a goal of your own, on your own log, for these days. The others see your label
        and the % of your limit you've spent, never amounts or what you count.
      </p>
      {preview.joinError ? (
        <p className="error-message">! {circleErrorText(preview.joinError)}</p>
      ) : null}
      <div className="ButtonRow">
        <Button text="not now" size="md" variant="secondary" disabled={busy} onClick={onDecline} />
        <Button
          text="join with a goal"
          size="md"
          disabled={busy || !!preview.joinError}
          onClick={onJoin}
        />
      </div>
      <p className="CircleInvite__back">
        <Link to="/goals">back to goals</Link>
      </p>
    </div>
  );
};

const JoinSheet = ({
  circleId,
  preview,
  today,
  onClose,
}: {
  circleId: string;
  preview: CircleInvitePreview;
  today: string;
  onClose: () => void;
}) => {
  const { user } = useCurrentUser();
  const { profile } = useProfile(user?.id);
  const { ledgers, defaultLedgerId, isLoading, ...goalChoices } = useGoalLedgers();
  const { joinCircle } = useCircleActions();
  const [step, setStep] = useState<{ index: number; count: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const onStep = useCallback((index: number, count: number) => setStep({ index, count }), []);

  const save = async (r: CircleWizardResult) => {
    setError(null);
    try {
      await joinCircle.mutate({ circleId, ...goalArg(r.goal), label: r.label });
      onClose();
    } catch (err) {
      const code = circleErrorReason(err);
      if (!code) reportError(err, { feature: "circles", action: "join" });
      setError(circleErrorText(code));
    }
  };

  return (
    <Modal isOpen onClose={onClose} disabled={joinCircle.isLoading} className="GoalSheet">
      <Modal.Header
        title={`join circle${step ? ` · step ${step.index + 1} of ${step.count}` : ""}`}
      />
      <Modal.Body>
        {isLoading ? (
          <LoadingDots label="loading" />
        ) : (
          <CircleWizard
            ledgers={ledgers}
            defaultLedgerId={defaultLedgerId}
            today={today}
            join={{
              title: preview.title,
              period: preview.period,
              rhythm: preview.rhythm,
              weekday: preview.weekday,
            }}
            me={{ name: user?.displayName ?? "you", avatar: profile?.avatar }}
            {...goalChoices}
            busy={joinCircle.isLoading}
            saveError={error}
            onCancel={onClose}
            onSave={save}
            onStep={onStep}
          />
        )}
      </Modal.Body>
    </Modal>
  );
};

/** "+ new circle": the create wizard in a sheet; opens the circle once it's made. */
export const NewCircleSheet = ({ onClose }: { onClose: () => void }) => {
  const { user } = useCurrentUser();
  const { profile } = useProfile(user?.id);
  const { today } = useToday();
  const navigate = useNavigate();
  const { ledgers, defaultLedgerId, isLoading, ...goalChoices } = useGoalLedgers();
  const { createCircle } = useCircleActions();
  const [step, setStep] = useState<{ index: number; count: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const onStep = useCallback((index: number, count: number) => setStep({ index, count }), []);

  const save = async (r: CircleWizardResult) => {
    setError(null);
    try {
      const { circleId } = await createCircle.mutate({
        title: r.title,
        period: r.period,
        rhythm: r.rhythm,
        ...(r.weekday ? { weekday: r.weekday } : {}),
        ...goalArg(r.goal),
        label: r.label,
        friendIds: r.friendIds,
      });
      void navigate(`/c/${circleId}`);
    } catch (err) {
      const code = circleErrorReason(err);
      if (!code) reportError(err, { feature: "circles", action: "create" });
      setError(circleErrorText(code));
    }
  };

  return (
    <Modal isOpen onClose={onClose} disabled={createCircle.isLoading} className="GoalSheet">
      <Modal.Header
        title={`new circle${step ? ` · step ${step.index + 1} of ${step.count}` : ""}`}
      />
      <Modal.Body>
        {isLoading ? (
          <LoadingDots label="loading" />
        ) : (
          <CircleWizard
            ledgers={ledgers}
            defaultLedgerId={defaultLedgerId}
            today={today}
            me={{ name: user?.displayName ?? "you", avatar: profile?.avatar }}
            {...goalChoices}
            busy={createCircle.isLoading}
            saveError={error}
            onCancel={onClose}
            onSave={save}
            onStep={onStep}
          />
        )}
      </Modal.Body>
    </Modal>
  );
};
