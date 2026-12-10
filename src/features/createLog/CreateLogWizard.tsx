import { ReactNode, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import dayjs from "@/utils/configuredDayjs";
import { formatDate, formatTime } from "@/utils/dateFormat";

import { useCurrentUser } from "@/contexts";
import { useToastContext } from "@/hooks/useToastContext";
import { FriendPicker } from "@/features/invites/FriendPicker";
import { inviteFriendsToLog } from "@/features/invites/logInvites";
import type { LogKind } from "@/types/notification";
import { useLogGroupQuery } from "@/hooks/useLogGroupQuery";
import { useLedgerQuery } from "@/hooks/useLedgerQuery";
import { useGetLedger } from "@/hooks/useGetLedger";
import { writeSelfNotification } from "@/hooks/useNotifications";
import { Currency } from "@/types/user";
import { ledgerStartCurrency } from "@/utils/currency";
import { reportError } from "@/utils/reportError";
import { isEmailUnconfirmedError } from "@/utils/confirmedEmail";
import { useConfirmEmail } from "@/features/account/confirmEmail/confirmEmailContext";
import RowButton from "@/components/RowButton";
import { auth } from "@/config/firebase-config";
import { isGuest } from "@/features/auth/guest";
import { dropCreateLogDraft, keepCreateLogDraft, peekCreateLogDraft } from "./guestDraft";
import { useGetMyLedgers } from "@/hooks/useGetMyLedgers";
import { monthKeyOf, todayInTz } from "@/utils/ledger";
import { parentChoices, shouldAutoOpenSublogIntro } from "@/utils/sublogs";
import SublogIntro from "@/features/ledger/sublogs/SublogIntro";
import { linkSublog, sublogErrorMessage } from "@/features/ledger/sublogs/sublogApi";

import ChoiceCards from "@/components/ChoiceCards";
import Field from "@/components/Field";
import SectionLabel from "@/components/SectionLabel";
import Switch from "@/components/Switch";
import Wizard from "@/components/Wizard/Wizard";
import CurrencySelect from "@/components/CurrencySelect";

import {
  friendsToInvite,
  hasRoomForFriends,
  isStepValid,
  LogMode,
  MAX_PARTICIPANTS,
  participantsError,
  reachableStepIndex,
  runLength,
  scheduleError,
  STEP_LABELS,
  stepsFor,
  stepsForState,
  sublogLineName,
  sublogNameError,
  splitsCosts,
  presetFromParams,
  defaultParticipants,
  withMode,
  titleError,
  WizardState,
} from "./wizardSteps";
import { track } from "@/utils/analytics";

import "./CreateLogWizard.scss";

const initialState = (defaultCurrency: Currency): WizardState => ({
  mode: null,
  title: "",
  maxParticipants: defaultParticipants(null),
  startDate: dayjs().format("YYYY-MM-DD"),
  startTime: "00:00",
  endDate: dayjs().add(1, "month").format("YYYY-MM-DD"),
  endTime: "23:59",
  defaultCurrency,
  inviteFriendIds: [],
  parentId: null,
  sublogName: "",
});

const MODE_OPTIONS: Array<{ mode: LogMode; title: string; lines: string[] }> = [
  {
    mode: "social",
    title: "social",
    lines: [
      "A time-boxed log group, up to a month long.",
      "Everyone posts about their day's spending; insights unlock when it ends.",
    ],
  },
  {
    mode: "financial",
    title: "financial",
    lines: [
      "An ongoing spending tracker with no end date.",
      "One entry per purchase, by category, with stats that are always on.",
    ],
  },
];

/** The "part of" choice for a log that stands alone. */
const NO_PARENT = "~none";

/** "2 picked · 3 spots left", for the friends step's label. */
const spotsNote = (picked: number, spots: number) => {
  const left = Math.max(0, spots - picked);
  const leftNote = `${left} spot${left === 1 ? "" : "s"} left`;
  return picked ? `${picked} picked · ${leftNote}` : leftNote;
};

const fmtDateTime = (date: string, time: string) => {
  const at = dayjs(`${date}T${time}`);
  return `${formatDate(dayjs(date))} ${at.isValid() ? formatTime(at) : time}`;
};

export const CreateLogWizard = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useCurrentUser();
  const { addNewLogGroup } = useLogGroupQuery();
  const { createLedger } = useLedgerQuery();
  const { showToast } = useToastContext();
  // Held from the first write until we navigate away, across every step of creating (the
  // log, then linking and inviting), so Next can't create a second log in the gaps.
  const [isSubmitting, setIsSubmitting] = useState(false);

  // A guest who saved their account from the friends step comes back here after the
  // reload with what they'd filled in (guestDraft.ts). It's read once and taken out of
  // storage, and only shown once the signed-in account is known to be its owner: /create
  // works signed out, so nobody else using this browser ever sees it.
  const [draft] = useState(() => peekCreateLogDraft());
  const [state, setState] = useState<WizardState>(() => ({
    ...initialState(ledgerStartCurrency(user)),
    ...presetFromParams(searchParams),
  }));
  useEffect(() => {
    if (draft) dropCreateLogDraft();
  }, [draft]);
  const [draftRestored, setDraftRestored] = useState(false);
  if (draft && !draftRestored && user?.userId === draft.uid) {
    setDraftRestored(true);
    setState(draft.state);
  }
  // Inviting needs a confirmed email (utils/confirmedEmail.ts). Until then nobody is
  // invited, so review never promises invites that won't go out.
  const { confirmed, showConfirmEmail } = useConfirmEmail();
  const invitees = confirmed ? friendsToInvite(state) : [];
  const update = (patch: Partial<WizardState>) => setState((prev) => ({ ...prev, ...patch }));

  const steps = stepsForState(state);
  // The step lives in the URL so the browser back button walks back through the wizard.
  const stepIndex = reachableStepIndex(Number(searchParams.get("step") ?? 0), state);
  const step = steps[stepIndex];
  const isLast = stepIndex === steps.length - 1;
  const canAdvance = isStepValid(step, state);

  const submitFailed = addNewLogGroup.isError || createLedger.isError;

  // Logs this one could be part of (the "parent" step), personal first.
  const { ledgers: myLedgers } = useGetMyLedgers();
  const parents = parentChoices(myLedgers, user?.userId ?? "");
  const parent = parents.find((c) => c.ledger.id === state.parentId)?.ledger;
  // A preset parent (?parent=) that can't be one after all: back to standing alone, so
  // the step never shows a pick that isn't on offer. Waits for the logs to load.
  if (
    state.parentId &&
    myLedgers.length > 0 &&
    !parents.some((c) => c.ledger.id === state.parentId && !c.disabledReason)
  ) {
    update({ parentId: null });
  }
  // "What's a sublog?": opens by itself the first time someone reaches the step, and
  // from its link any time.
  const [introClosed, setIntroClosed] = useState(false);
  const [introAsked, setIntroAsked] = useState(false);

  // Best effort, like invites: the log exists either way, and can be linked from its
  // Manage menu later.
  const linkToParent = async (ledgerId: string) => {
    if (!parent || !user) return;
    const sharedParent = (parent.memberUids?.length ?? 1) > 1;
    try {
      await linkSublog({
        childId: ledgerId,
        parentId: parent.id,
        name: sublogLineName(state),
        // A new log has no history: it counts from this month.
        since: monthKeyOf(todayInTz(user.timezone)),
      });
      track("sublog_linked", { from: "wizard", include_past: false, shared_parent: sharedParent });
    } catch (err) {
      const { expected } = sublogErrorMessage(err);
      if (!expected) reportError(err, { feature: "sublogs", action: "link_on_create" });
      showToast(
        `Your log is ready, but it doesn't count in ${parent.title} yet. Link it from its manage menu.`,
      );
    }
  };

  const goTo = (index: number) => {
    setSearchParams(index === 0 ? {} : { step: String(index) });
  };

  // Best effort: the log exists either way, and invites can be sent again from inside it.
  const sendInvites = async (logId: string, logKind: LogKind) => {
    const friendIds = invitees;
    if (!friendIds.length) return;
    try {
      await inviteFriendsToLog(logId, logKind, friendIds);
    } catch (err) {
      if (isEmailUnconfirmedError(err)) {
        showToast(
          "Your log is ready. Confirm your email, then invite friends from its invite button.",
        );
        showConfirmEmail();
        return;
      }
      reportError(err, { feature: "log_invites", action: "invite_on_create", tags: { logKind } });
      showToast(
        "Your log is ready, but the invites didn't go out. Try again from its invite button.",
      );
    }
  };

  const submit = async () => {
    if (!user?.userId || !state.mode || !isStepValid("review", state)) return;
    setIsSubmitting(true);
    dropCreateLogDraft();
    try {
      if (state.mode === "social") {
        const title = state.title.trim();
        const groupId = await addNewLogGroup.mutate({
          title,
          max_participants: state.maxParticipants,
          startWallClock: `${state.startDate}T${state.startTime}`,
          endWallClock: `${state.endDate}T${state.endTime}`,
          currentUserId: user.userId,
        });
        void writeSelfNotification({
          userDocId: user.id,
          type: "log_created",
          groupId,
          groupName: title,
          logKind: "social",
        });
        track("create_log", {
          log_kind: "social",
          invited_friends: invitees.length,
        });
        await sendInvites(groupId, "social");
        void navigate("/dashboard", { replace: true });
      } else {
        const ledgerId = await createLedger.mutate({
          title: state.title,
          max_participants: state.maxParticipants,
          defaultCurrency: state.defaultCurrency,
          member: { uid: user.userId, userDocId: user.id },
          splitSince: splitsCosts(state) ? todayInTz(user.timezone) : undefined,
        });
        if (splitsCosts(state)) track("split_toggled", { on: true, shared: true });
        void writeSelfNotification({
          userDocId: user.id,
          type: "log_created",
          groupId: ledgerId,
          groupName: state.title.trim(),
          logKind: "ledger",
        });
        track("create_log", {
          log_kind: "financial",
          invited_friends: invitees.length,
        });
        await linkToParent(ledgerId);
        await sendInvites(ledgerId, "ledger");
        void navigate(`/l/${ledgerId}`, { replace: true });
      }
    } catch (err) {
      reportError(err, {
        feature: "create_log",
        action: "create_log",
        tags: { mode: state.mode },
      });
      setIsSubmitting(false);
    }
  };

  const handleNext = () => {
    if (!canAdvance || isSubmitting) return;
    if (isLast) void submit();
    else goTo(stepIndex + 1);
  };

  // Picking a type changes the steps ahead (financial has more); next moves on.
  const chooseMode = (mode: LogMode) => setState((prev) => ({ ...prev, ...withMode(prev, mode) }));

  const scheduleMessage = scheduleError(state.startDate, state.endDate);
  // New users already have a solo "personal" financial log (made at sign-up), and some
  // came here thinking they needed to create one. Point at it while they pick a type,
  // as long as it still exists (deleted personal logs stay deleted).
  const personal = useGetLedger(user?.personalLedgerId, step === "type");

  let body: ReactNode = null;
  switch (step) {
    case "type":
      body = (
        <>
          <h3 className="Wizard__question">what kind of log are you starting?</h3>
          <ChoiceCards
            aria-label="Log type"
            value={state.mode}
            onChange={chooseMode}
            options={MODE_OPTIONS.map((option) => ({
              id: option.mode,
              title: option.title,
              lines: option.lines,
            }))}
          />
          {personal.ledger && (
            <p className="Wizard__note">
              You already have a financial log just for you:{" "}
              <Link to={`/l/${personal.ledger.id}`} className="keep-case">
                {personal.ledger.title}
              </Link>
              . Another can keep something separate, like a trip or a side project.
            </p>
          )}
        </>
      );
      break;

    case "basics":
      body = (
        <>
          <h3 className="Wizard__question">give it a name</h3>
          <Field
            label="title"
            value={state.title}
            onChange={(e) => update({ title: e.target.value })}
            error={titleError(state.title)}
          />
          <Field
            label="up to how many people, you included"
            type="number"
            inputMode="numeric"
            min={1}
            max={MAX_PARTICIPANTS}
            value={state.maxParticipants}
            onChange={(e) => update({ maxParticipants: Number(e.target.value) })}
            error={participantsError(state.maxParticipants)}
          />
          <p className="Wizard__hint">
            {state.mode === "financial"
              ? "Set this to 1 to keep the log to yourself. You can invite others later if there's room."
              : "You can invite friends in a later step, or with a link once the group is created."}
          </p>
          {state.mode === "financial" && hasRoomForFriends(state) && (
            <Switch
              label="split costs between members"
              hint="Keeps track of who owes whom, from today. You can change this later in Manage."
              checked={state.splitCosts === true}
              onChange={(splitCosts) => update({ splitCosts })}
            />
          )}
        </>
      );
      break;

    case "schedule":
      body = (
        <>
          <h3 className="Wizard__question">when does it run?</h3>
          <section className="CreateLogWizard__when" aria-labelledby="create-starts">
            <SectionLabel as="h4" id="create-starts">
              starts
            </SectionLabel>
            <div className="CreateLogWizard__dateTime">
              <Field
                label="date"
                type="date"
                value={state.startDate}
                onChange={(e) => update({ startDate: e.target.value })}
              />
              <Field
                label="time"
                type="time"
                value={state.startTime}
                onChange={(e) => update({ startTime: e.target.value })}
              />
            </div>
          </section>
          <section className="CreateLogWizard__when" aria-labelledby="create-ends">
            <SectionLabel as="h4" id="create-ends">
              ends
            </SectionLabel>
            <div className="CreateLogWizard__dateTime">
              <Field
                label="date"
                type="date"
                value={state.endDate}
                onChange={(e) => update({ endDate: e.target.value })}
                error={scheduleMessage}
              />
              <Field
                label="time"
                type="time"
                value={state.endTime}
                onChange={(e) => update({ endTime: e.target.value })}
              />
            </div>
          </section>
          {runLength(state) && (
            <p className="CreateLogWizard__runs">
              <strong>{runLength(state)}</strong>
              <span>up to a month</span>
            </p>
          )}
          <p className="Wizard__hint">
            Times are in your time zone
            {user?.timezone ? (
              <>
                , <span className="keep-case">{user.timezone}</span>
              </>
            ) : null}
            .
          </p>
        </>
      );
      break;

    case "parent": {
      const sharedWith = (parent?.memberUids?.length ?? 1) - 1;
      body = (
        <>
          <h3 className="Wizard__question">part of another log?</h3>
          <p className="Wizard__hint">
            Your spending in <span className="keep-case">{state.title.trim()}</span> can also count
            as one line in a log you already keep, like a trip inside your everyday spending.{" "}
            <button type="button" className="SublogHelp" onClick={() => setIntroAsked(true)}>
              what&apos;s a sublog?
            </button>
          </p>
          <ChoiceCards
            aria-label="Part of"
            value={state.parentId ?? NO_PARENT}
            onChange={(id) => update({ parentId: id === NO_PARENT ? null : id })}
            options={[
              { id: NO_PARENT, title: "no, it stands alone" },
              ...parents.map(({ ledger, disabledReason }) => {
                const others = (ledger.memberUids?.length ?? 1) - 1;
                return {
                  id: ledger.id,
                  title: <span className="keep-case">{ledger.title}</span>,
                  disabled: !!disabledReason,
                  lines: [
                    disabledReason ??
                      (others > 0
                        ? `shared with ${others} other${others > 1 ? "s" : ""}`
                        : "just you"),
                  ],
                };
              }),
            ]}
          />
          {parent && (
            <>
              <Field
                label="counts as"
                value={state.sublogName}
                placeholder={state.title.trim()}
                onChange={(e) => update({ sublogName: e.target.value })}
                error={sublogNameError(state.sublogName)}
              />
              <p className="Wizard__hint">
                Its total shows as one line in <span className="keep-case">{parent.title}</span>,
                from this month on. You log the details here.
                {sharedWith > 0 &&
                  ` Everyone in ${parent.title} will see that line; only spending by people in both logs counts there.`}
              </p>
            </>
          )}
        </>
      );
      break;
    }

    case "currency":
      body = (
        <>
          <h3 className="Wizard__question">what currency do you usually spend in?</h3>
          <CurrencySelect
            id="wizard-default-currency"
            label="default currency"
            value={state.defaultCurrency}
            onChange={(defaultCurrency) => update({ defaultCurrency })}
          />
          <p className="Wizard__hint">
            New entries start in this currency, but any entry can use a different one. Totals are
            kept per currency and never converted.
          </p>
        </>
      );
      break;

    case "friends":
      body = (
        <>
          <h3 className="Wizard__question">invite friends?</h3>
          {confirmed ? (
            <>
              <section className="CreateLogWizard__friends" aria-labelledby="create-friends">
                <SectionLabel
                  as="h4"
                  id="create-friends"
                  aside={
                    <span className="CreateLogWizard__aside">
                      {spotsNote(state.inviteFriendIds.length, state.maxParticipants - 1)}
                    </span>
                  }
                >
                  friends
                </SectionLabel>
                <FriendPicker
                  selected={state.inviteFriendIds}
                  onChange={(inviteFriendIds) => update({ inviteFriendIds })}
                  max={state.maxParticipants - 1}
                />
              </section>
              <p className="Wizard__hint">
                Invites go out when the log is created. You can also share a link from the log
                later.
              </p>
            </>
          ) : !user ? (
            <p>
              Sign in to create the log and invite friends. You can also invite them later from its
              invite button.
            </p>
          ) : (
            <>
              <p>
                {isGuest(auth.currentUser)
                  ? "Save your account to invite friends."
                  : "Confirm your email address to invite friends."}{" "}
                You can still create the log now and invite them later from its invite button.
              </p>
              <RowButton
                onClick={() => {
                  // Saving reloads the page: keep what they've filled in for after.
                  const guest = auth.currentUser;
                  if (guest && isGuest(guest)) keepCreateLogDraft(guest.uid, state);
                  showConfirmEmail();
                }}
              >
                {isGuest(auth.currentUser) ? "save account" : "confirm email"}
              </RowButton>
            </>
          )}
        </>
      );
      break;

    case "review":
      body = (
        <>
          <h3 className="Wizard__question">ready to go?</h3>
          <dl className="Wizard__review">
            <dt>Type</dt>
            <dd>{state.mode === "social" ? "Social log group" : "Financial log"}</dd>
            <dt>Title</dt>
            <dd>{state.title.trim()}</dd>
            <dt>People</dt>
            <dd>{state.maxParticipants === 1 ? "Just you" : `Up to ${state.maxParticipants}`}</dd>
            {invitees.length > 0 && (
              <>
                <dt>Inviting</dt>
                <dd>
                  {invitees.length} friend
                  {invitees.length > 1 && "s"}
                </dd>
              </>
            )}
            {state.mode === "social" ? (
              <>
                <dt>Runs</dt>
                <dd>
                  {fmtDateTime(state.startDate, state.startTime)} to{" "}
                  {fmtDateTime(state.endDate, state.endTime)}
                </dd>
              </>
            ) : (
              <>
                <dt>Part of</dt>
                <dd>
                  {parent ? (
                    <>
                      <span className="keep-case">{parent.title}</span>, as{" "}
                      <span className="keep-case">{sublogLineName(state)}</span>
                    </>
                  ) : (
                    "nothing: it stands alone"
                  )}
                </dd>
                <dt>Default currency</dt>
                <dd>{state.defaultCurrency}</dd>
                {splitsCosts(state) && (
                  <>
                    <dt>Split costs</dt>
                    <dd>Between members, from today</dd>
                  </>
                )}
                <dt>Categories</dt>
                <dd>Starts with 10 common categories. You can customise them later.</dd>
              </>
            )}
          </dl>
          {submitFailed && (
            <div className="error-message">Failed to create your log. Please try again.</div>
          )}
        </>
      );
      break;
  }

  const labels = (state.mode ? steps : stepsFor("social", true)).map((s, i) =>
    i === 2 && !state.mode ? "details" : STEP_LABELS[s],
  );

  const introAuto = step === "parent" && shouldAutoOpenSublogIntro(user) && !introClosed;

  return (
    <>
      <SublogIntro
        isOpen={introAsked || introAuto}
        from={introAsked ? "help" : "wizard"}
        onClose={() => {
          setIntroClosed(true);
          setIntroAsked(false);
        }}
      />
      <Wizard
        className="CreateNewLog CreateLogWizard"
        title="new log"
        labels={labels}
        stepIndex={stepIndex}
        onBack={() => goTo(stepIndex - 1)}
        onNext={handleNext}
        nextText={
          // Before a type is picked, its step is the only one: still "next".
          isLast && state.mode
            ? state.mode === "social"
              ? "start log group"
              : "start financial log"
            : steps[stepIndex + 1] === "review"
              ? "next · review"
              : "next"
        }
        nextDisabled={!canAdvance || (isLast && !user?.userId)}
        busy={isSubmitting}
      >
        {body}
      </Wizard>
    </>
  );
};

export default CreateLogWizard;
