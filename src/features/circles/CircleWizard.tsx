import { ReactNode, useEffect, useState } from "react";

import Avatar from "@/components/Avatar";
import ChoiceCards from "@/components/ChoiceCards";
import Field from "@/components/Field";
import Wizard from "@/components/Wizard/Wizard";
import { GoalWizard } from "@/features/goals/GoalWizard";
import FriendPicker from "@/features/invites/FriendPicker";
import type { CircleGoalChoice, CircleRhythm } from "@/types/circle";
import type { Goal, GoalInput, GoalPeriod } from "@/types/goal";
import type { Ledger } from "@/types/ledger";
import { useDateFormat } from "@/utils/dateFormat";
import { goalSentence, periodLabel, PRESET_NAMES } from "@/utils/goals";
import {
  availablePresets,
  earliestGoalStart,
  GoalPreset,
  resolvePreset,
} from "../../../functions/src/goalPlan";
import {
  CircleError,
  goalCircleIds,
  MAX_CIRCLE_LABEL,
  MAX_CIRCLE_MEMBERS,
  MAX_CIRCLE_TITLE,
  validateCircle,
} from "../../../functions/src/circlePlan";
import { WEEKDAYS, goalsForCircle, rhythmLabel } from "./circleWords";

import "./Circles.scss";

type Step = "circle" | "rhythm" | "friends" | "goal" | "shown" | "check";

const CREATE: Step[] = ["circle", "rhythm", "friends", "goal", "shown", "check"];
const JOIN: Step[] = ["goal", "shown", "check"];
const LABELS: Record<Step, string> = {
  circle: "circle",
  rhythm: "rhythm",
  friends: "friends",
  goal: "goal",
  shown: "shown",
  check: "check",
};

const CIRCLE_ERRORS: Partial<Record<CircleError, string>> = {
  title: `Give it a name, up to ${MAX_CIRCLE_TITLE} characters.`,
  rhythm: "Pick daily, or a day of the week.",
  period: "Pick dates that haven't passed, the start before the end.",
  start: "A circle starts this month or later.",
  length: "Keep it to a year at most, ending within two years.",
};

export type CircleWizardResult = {
  title: string;
  period: GoalPeriod;
  rhythm: CircleRhythm;
  weekday?: number;
  friendIds: string[];
  /** A new goal, or one of the person's own with the circle's days. */
  goal: CircleGoalChoice;
  label: string;
};

type CircleWizardProps = {
  /** The financial logs a goal can go on. */
  ledgers: ReadonlyArray<Ledger>;
  defaultLedgerId?: string;
  /** The person's own day. */
  today: string;
  /** Joining: the circle's name and days are set, and there's nobody to invite. */
  join?: { title: string; period: GoalPeriod; rhythm: CircleRhythm; weekday: number | null };
  /** The person's own name and avatar, for the "what others see" preview. */
  me: { name: string; avatar?: string[] | null };
  /** Their open goals: one with the circle's days can come into it instead of a new one. */
  goals?: ReadonlyArray<Goal>;
  /**
   * Every log they're in, archived ones too: an open goal on any of them can come in
   * (archiving only hides a log). `ledgers` alone, for a new goal, by default.
   */
  goalLedgers?: ReadonlyArray<Ledger>;
  /** A circle's name by id, for "also in …" beside a goal that's in others. */
  circleTitle?: (circleId: string) => string | undefined;
  /** They're at the most open goals: only one they have can come in. */
  goalsFull?: boolean;
  busy?: boolean;
  /** The server's answer when saving failed, shown on the check step. */
  saveError?: string | null;
  onCancel: () => void;
  onSave: (result: CircleWizardResult) => void;
  onStep?: (index: number, count: number) => void;
};

type PeriodChoice = GoalPreset | "custom";

/**
 * Starting a goal circle, or joining one (mockups: CircleWizard). Starting: a name and
 * dates, how often to say how it's going, which friends to ask, your own goal for those
 * dates (one you have with those days, or a new one through the goal wizard's steps, as
 * one), the label the others see, then a look at it all. Joining: the last three.
 */
export const CircleWizard = ({
  ledgers,
  defaultLedgerId,
  today,
  join,
  me,
  goals = [],
  goalLedgers = ledgers,
  circleTitle = () => undefined,
  goalsFull = false,
  busy,
  saveError,
  onCancel,
  onSave,
  onStep,
}: CircleWizardProps) => {
  const { prefs } = useDateFormat();
  const flow = join ? JOIN : CREATE;
  const [step, setStep] = useState<Step>(flow[0]);
  const at = flow.indexOf(step);
  useEffect(() => onStep?.(at, flow.length), [at, flow.length, onStep]);

  const [title, setTitle] = useState("");
  const presets = availablePresets(today).filter((p) => resolvePreset(p, today).start >= today);
  const [periodChoice, setPeriodChoice] = useState<PeriodChoice | null>(null);
  const [customStart, setCustomStart] = useState(today);
  const [customEnd, setCustomEnd] = useState("");
  const [rhythm, setRhythm] = useState<CircleRhythm | null>(join?.rhythm ?? null);
  const [weekday, setWeekday] = useState<number>(join?.weekday ?? 7);
  const [friendIds, setFriendIds] = useState<string[]>([]);
  const [goal, setGoal] = useState<GoalInput | null>(null);
  const [backToGoal, setBackToGoal] = useState(false);
  // One of theirs ("existing"), or a new one; "new" opens the goal wizard's steps.
  const [pick, setPick] = useState<{ kind: "existing"; id: string } | { kind: "new" } | null>(null);
  const [makingNew, setMakingNew] = useState(false);
  const [label, setLabel] = useState("");

  const period: GoalPeriod | null = join
    ? join.period
    : periodChoice === null
      ? null
      : periodChoice === "custom"
        ? { kind: "custom", start: customStart, end: customEnd }
        : resolvePreset(periodChoice, today);
  const circleError =
    join || !period || !rhythm
      ? null
      : validateCircle(
          { title, period, rhythm, ...(rhythm === "weekly" ? { weekday } : {}) },
          today,
        );
  // Only goals on a log they're still in (archived or not).
  const matching = goalsForCircle(goals, period).filter((g) =>
    goalLedgers.some((l) => l.id === g.ledgerId),
  );
  const categoriesOf = (ledgerId: string) =>
    (goalLedgers.find((l) => l.id === ledgerId) ?? ledgers.find((l) => l.id === ledgerId))
      ?.categories ?? [];
  const existing =
    pick?.kind === "existing" ? (matching.find((g) => g.id === pick.id) ?? null) : null;
  // With none of theirs to bring, the goal step is the goal wizard straight away.
  const newGoalFlow = makingNew || matching.length === 0;
  const chosenGoal: GoalInput | null = existing ?? (pick?.kind === "existing" ? null : goal);
  const cleanLabel = label.replace(/\s+/g, " ").trim();
  const go = (to: Step) => setStep(to);
  const back = () => (at > 0 ? go(flow[at - 1]) : onCancel());

  const stepOk: Record<Step, boolean> = {
    circle:
      !!title.trim() &&
      !!period &&
      (periodChoice !== "custom" || (!!customStart && !!customEnd)) &&
      (!circleError || circleError === "rhythm"),
    rhythm: !!rhythm,
    friends: true,
    goal: !!existing || (pick?.kind === "new" && !goalsFull),
    shown: cleanLabel.length > 0 && cleanLabel.length <= MAX_CIRCLE_LABEL,
    check: !!period && !!rhythm && !!chosenGoal && !!cleanLabel && !circleError,
  };

  const save = () => {
    if (!period || !rhythm || !chosenGoal || !stepOk.check) return;
    onSave({
      title: join?.title ?? title.replace(/\s+/g, " ").trim(),
      period,
      rhythm,
      ...(rhythm === "weekly" ? { weekday } : {}),
      friendIds,
      goal: existing
        ? { kind: "existing", goalId: existing.id }
        : {
            kind: "new",
            goal: {
              ledgerId: chosenGoal.ledgerId,
              scope: chosenGoal.scope,
              currency: chosenGoal.currency,
              target: chosenGoal.target,
            },
          },
      label: cleanLabel,
    });
  };

  // The goal steps are the goal wizard's own, in its frame, with the circle's steps
  // around them.
  if (step === "goal" && period && newGoalFlow && !(goalsFull && matching.length > 0)) {
    const before = flow.slice(0, at).map((s) => LABELS[s]);
    const after = flow.slice(at + 1).map((s) => LABELS[s]);
    return (
      <GoalWizard
        key={backToGoal ? "back" : "fresh"}
        ledgers={ledgers}
        defaultLedgerId={defaultLedgerId}
        today={today}
        fixedPeriod={period}
        joining={!!join}
        initial={goal ?? undefined}
        startAtEnd={backToGoal}
        frame={{ before, label: LABELS.goal, after }}
        // Back from its first step: to the choice of goal, if there was one.
        onCancel={makingNew && matching.length > 0 ? () => setMakingNew(false) : back}
        onSave={(draft) => {
          setGoal(draft);
          setPick({ kind: "new" });
          setBackToGoal(true);
          go("shown");
        }}
      />
    );
  }

  let body: ReactNode = null;
  switch (step) {
    case "goal":
      body = (
        <>
          <h3 className="Wizard__question">Which goal?</h3>
          <div role="radiogroup" aria-label="Which goal" className="GoalWizard__periods">
            {matching.map((g) => {
              const chosen = pick?.kind === "existing" && pick.id === g.id;
              const also = goalCircleIds(g)
                .map(circleTitle)
                .filter((t): t is string => !!t);
              return (
                <button
                  key={g.id}
                  type="button"
                  role="radio"
                  aria-checked={chosen}
                  className={
                    chosen ? "GoalWizard__period GoalWizard__period--chosen" : "GoalWizard__period"
                  }
                  onClick={() => setPick({ kind: "existing", id: g.id })}
                >
                  <strong aria-hidden="true">{chosen ? "(•)" : "( )"}</strong>
                  <span className="GoalWizard__periodName">
                    {goalSentence(g, categoriesOf(g.ledgerId), today)}
                  </span>
                  <span className="GoalWizard__periodRange keep-case">
                    {also.length ? `also in ${also.join(", ")}` : ""}
                  </span>
                </button>
              );
            })}
            <button
              type="button"
              role="radio"
              aria-checked={pick?.kind === "new"}
              disabled={goalsFull}
              className={
                pick?.kind === "new"
                  ? "GoalWizard__period GoalWizard__period--chosen"
                  : "GoalWizard__period"
              }
              onClick={() => setPick({ kind: "new" })}
            >
              <strong aria-hidden="true">{pick?.kind === "new" ? "(•)" : "( )"}</strong>
              <span className="GoalWizard__periodName">a new goal…</span>
              <span className="GoalWizard__periodRange" />
            </button>
          </div>
          <p className="Wizard__hint">
            {goalsFull
              ? "That's as many open goals as you can have, so bring one of these."
              : "A goal of yours with exactly these days can come in as it is, and stay in your other circles too. Or set a new one."}
          </p>
        </>
      );
      break;

    case "circle":
      body = (
        <>
          <h3 className="Wizard__question">A new circle</h3>
          <Field
            label="a name for it"
            value={title}
            maxLength={MAX_CIRCLE_TITLE}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="january, gently"
            autoComplete="off"
            hint='Everyone in it sees the name. A theme works well: "no-spend february", "saving for the trip".'
          />
          <div role="radiogroup" aria-label="When" className="GoalWizard__periods">
            {[...presets, "custom" as const].map((p) => {
              const chosen = periodChoice === p;
              return (
                <button
                  key={p}
                  type="button"
                  role="radio"
                  aria-checked={chosen}
                  className={
                    chosen ? "GoalWizard__period GoalWizard__period--chosen" : "GoalWizard__period"
                  }
                  onClick={() => setPeriodChoice(p)}
                >
                  <strong aria-hidden="true">{chosen ? "(•)" : "( )"}</strong>
                  <span className="GoalWizard__periodName">
                    {p === "custom" ? "my own dates…" : PRESET_NAMES[p]}
                  </span>
                  <span className="GoalWizard__periodRange">
                    {p === "custom" ? "" : periodLabel(resolvePreset(p, today), today, prefs)}
                  </span>
                </button>
              );
            })}
          </div>
          {periodChoice === "custom" && (
            <div className="GoalWizard__dates">
              <Field
                label="from"
                type="date"
                value={customStart}
                min={earliestGoalStart(today)}
                onChange={(e) => setCustomStart(e.target.value)}
              />
              <Field
                label="to"
                type="date"
                value={customEnd}
                min={customStart || today}
                onChange={(e) => setCustomEnd(e.target.value)}
              />
            </div>
          )}
          {circleError && CIRCLE_ERRORS[circleError] && circleError !== "rhythm" && (
            <p className="error-message">! {CIRCLE_ERRORS[circleError]}</p>
          )}
          <p className="Wizard__hint">Everyone's goal runs for these dates.</p>
        </>
      );
      break;

    case "rhythm":
      body = (
        <>
          <h3 className="Wizard__question">How often to check in?</h3>
          <ChoiceCards
            aria-label="How often"
            value={rhythm}
            onChange={setRhythm}
            options={[
              {
                id: "daily",
                title: "every day",
                lines: ["a quick \u201chow's it going?\u201d each day"],
              },
              { id: "weekly", title: "once a week", lines: ["on a day you pick"] },
            ]}
          />
          {rhythm === "weekly" && (
            <div role="radiogroup" aria-label="Which day" className="CircleWizard__days">
              {WEEKDAYS.map((name, i) => (
                <button
                  key={name}
                  type="button"
                  role="radio"
                  aria-checked={weekday === i + 1}
                  className="CircleWizard__day"
                  onClick={() => setWeekday(i + 1)}
                >
                  {name}
                </button>
              ))}
            </div>
          )}
          <p className="Wizard__hint">
            On those days each of you is asked how it's going: pick a mood, add a line if you like.
            Skipping is fine.
          </p>
        </>
      );
      break;

    case "friends":
      body = (
        <>
          <h3 className="Wizard__question">Who's in it?</h3>
          <FriendPicker selected={friendIds} onChange={setFriendIds} max={MAX_CIRCLE_MEMBERS - 1} />
          <p className="Wizard__hint">
            {friendIds.length + 1} of {MAX_CIRCLE_MEMBERS} with you. Each friend gets an invite and
            joins with a goal of their own. You can invite more later, or start with no one.
          </p>
        </>
      );
      break;

    case "shown":
      body = (
        <>
          <h3 className="Wizard__question">What the others see</h3>
          <Field
            label="a label for your goal"
            value={label}
            maxLength={MAX_CIRCLE_LABEL}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="less eating out"
            autoComplete="off"
            hint='In your words, and as vague as you like: "less eating out", "the usual, but less".'
          />
          <p className="CircleWizard__seeLabel">the others will see</p>
          <div className="CircleWizard__preview" aria-hidden="true">
            <Avatar avatar={me.avatar} name={me.name} size={30} />
            <span>
              <strong>{me.name}</strong>
              {cleanLabel ? ` · ${cleanLabel}` : ""}
            </span>
            <strong>0%</strong>
          </div>
          <dl className="CircleWizard__shownNever">
            <div>
              <dt>shown</dt>
              <dd>
                your name, this label, the % of your limit you've spent, on track or not, and how
                it's going
              </dd>
            </div>
            <div>
              <dt>never</dt>
              <dd>amounts or currency, which log, what you count, your entries</dd>
            </div>
          </dl>
        </>
      );
      break;

    case "check": {
      const rows = [
        ...(join
          ? []
          : [
              { label: "name", value: title.trim(), to: "circle" as Step },
              {
                label: "when",
                value: period ? periodLabel(period, today, prefs) : "…",
                to: "circle" as Step,
              },
              {
                label: "rhythm",
                value: rhythm ? rhythmLabel(rhythm, weekday) : "…",
                to: "rhythm" as Step,
              },
              {
                label: "inviting",
                value: friendIds.length
                  ? `${friendIds.length} ${friendIds.length === 1 ? "friend" : "friends"}`
                  : "no one yet",
                to: "friends" as Step,
              },
            ]),
        {
          label: "your goal",
          value: chosenGoal
            ? goalSentence(chosenGoal, categoriesOf(chosenGoal.ledgerId), today)
            : "…",
          to: "goal" as Step,
        },
        { label: "shown as", value: cleanLabel, to: "shown" as Step },
      ];
      body = (
        <>
          <h3 className="Wizard__question">Look right?</h3>
          {join && (
            <p className="GoalWizard__sentence">
              <span className="keep-case">{join.title}</span> ·{" "}
              {periodLabel(join.period, today, prefs)} · {rhythmLabel(join.rhythm, join.weekday)}
            </p>
          )}
          <dl className="GoalWizard__review">
            {rows.map((row) => (
              <div key={row.label} className="GoalWizard__reviewRow">
                <dt>{row.label}</dt>
                <dd className={row.label === "name" ? "keep-case" : undefined}>{row.value}</dd>
                <button type="button" className="GoalWizard__change" onClick={() => go(row.to)}>
                  change
                </button>
              </div>
            ))}
          </dl>
          {circleError && CIRCLE_ERRORS[circleError] && (
            <p className="error-message">! {CIRCLE_ERRORS[circleError]}</p>
          )}
          {saveError && <p className="error-message">! {saveError}</p>}
          <p className="Wizard__hint">
            {join
              ? "Leave any time: your goal carries on as your own."
              : "Invites go out when you start it. Your goal is only yours; the others see its label and how far along you are."}
          </p>
        </>
      );
      break;
    }
  }

  return (
    <Wizard
      className="GoalWizard CircleWizard"
      labels={flow.map((s) => LABELS[s])}
      stepIndex={at}
      onBack={back}
      onCancel={onCancel}
      cancelText="cancel"
      onNext={() =>
        step === "check"
          ? save()
          : step === "goal" && pick?.kind === "new"
            ? setMakingNew(true)
            : go(flow[at + 1])
      }
      nextText={
        step !== "check"
          ? "next"
          : join
            ? "join"
            : friendIds.length
              ? `start · invite ${friendIds.length}`
              : "start circle"
      }
      nextDisabled={!stepOk[step]}
      busy={busy}
    >
      {body}
    </Wizard>
  );
};
