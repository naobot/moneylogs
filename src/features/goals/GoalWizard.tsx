import { ReactNode, useEffect, useMemo, useState } from "react";
import cx from "classnames";

import dayjs from "@/utils/configuredDayjs";
import Amount from "@/components/Amount";
import Button from "@/components/Button";
import Check from "@/components/Check";
import ChoiceCards from "@/components/ChoiceCards";
import Field from "@/components/Field";
import Switch from "@/components/Switch";
import Wizard from "@/components/Wizard/Wizard";
import type { Goal, GoalBaseline, GoalInput, GoalPeriod, GoalScope } from "@/types/goal";
import type { Ledger } from "@/types/ledger";
import { useLedgerMonths } from "@/hooks/useLedgerMonths";
import { useLedgerEntriesBetween } from "@/hooks/useGoals";
import { useDateFormat } from "@/utils/dateFormat";
import { fixedIdsOf } from "@/utils/fixedCosts";
import { entryCategories, resolveCategory, shiftMonth } from "@/utils/ledger";
import { formatAmount, parseAmount } from "@/utils/ledgerEntries";
import {
  atThatPace,
  completeSpan,
  goalSentence,
  isPartlyCovered,
  LimitReference,
  limitReferences,
  periodLabel,
  PRESET_NAMES,
  presetOf,
  roundFigure,
  scopeLabel,
  suggestedLimits,
} from "@/utils/goals";
import {
  availablePresets,
  baselineRange,
  canBeRelative,
  daysBetween,
  earliestGoalStart,
  GoalError,
  GoalPreset,
  MAX_GOAL_CATEGORIES,
  monthsOf,
  resolvePreset,
  shiftMonthKey,
  spentBetween,
  validateGoal,
} from "../../../functions/src/goalPlan";
import { entryMatches, parseQuery } from "../../../functions/src/entrySearchPlan";

import "./Goals.scss";

type Step = "log" | "count" | "when" | "limit" | "compare" | "check";
const LABELS: Record<Exclude<Step, "compare">, string> = {
  log: "log",
  count: "count",
  when: "when",
  limit: "limit",
  check: "check",
};

const ERRORS: Record<GoalError, string> = {
  ledger: "Pick a log.",
  currency: "Pick a currency.",
  categories: `Pick between 1 and ${MAX_GOAL_CATEGORIES} categories.`,
  keyword: "Type something to look for.",
  period: "Pick dates that haven't passed, the start before the end.",
  start: "Goals start this month or later.",
  length: "Keep it to a year at most, ending within two years.",
  amount: "Type an amount.",
  percent: "Type a percentage.",
  relative: "A percentage needs a whole month, quarter or year.",
};

type ScopeKind = GoalScope["kind"];
type PeriodChoice = GoalPreset | "custom";

type GoalWizardProps = {
  /** The financial logs a goal can be set on. */
  ledgers: ReadonlyArray<Ledger>;
  /** The person's own day ("YYYY-MM-DD"). */
  today: string;
  /** Editing an open goal: it opens on the check step, and its log can't change. */
  goal?: Goal;
  /** The log to start on (the personal log). */
  defaultLedgerId?: string;
  busy?: boolean;
  onCancel: () => void;
  onSave: (input: GoalInput) => void;
  /** Editing only: the way to remove it, under the check step. */
  onDelete?: () => void;
  /** Editing a goal that can't be deleted yet: why, in delete's place. */
  cantDelete?: string;
  /** Told the step on each change, for the sheet's header ("step 2 of 5"). */
  onStep?: (index: number, count: number) => void;
  /** A goal in a circle: the circle's days, so there's no "when" step to pick them. */
  fixedPeriod?: GoalPeriod;
  /** Joining a circle that may have begun already: its start isn't checked. */
  joining?: boolean;
  /** A new goal's starting values (coming back to it from a later step of a circle). */
  initial?: GoalInput;
  /** Open on the last step, as when coming back to it. */
  startAtEnd?: boolean;
  /**
   * Part of a longer flow (the circle wizard): its own steps show as one label between
   * the flow's others, there's no check step, and the last step's next hands the goal on
   * through onSave.
   */
  frame?: { before: string[]; label: string; after: string[] };
};

/**
 * Setting a goal, a step at a time (mockups: GoalWizard): which log, what counts (its
 * total, some categories, or a keyword), when, and a limit, an amount or a percentage,
 * which adds a "compared with" step. Then a look at the whole goal before saving.
 */
export const GoalWizard = ({
  ledgers,
  today,
  goal,
  defaultLedgerId,
  busy,
  onCancel,
  onSave,
  onDelete,
  cantDelete,
  onStep,
  fixedPeriod,
  joining,
  initial,
  startAtEnd,
  frame,
}: GoalWizardProps) => {
  const editing = !!goal;
  const seed: GoalInput | undefined = goal ?? initial;
  const { prefs } = useDateFormat();
  const [ledgerId, setLedgerId] = useState(
    seed?.ledgerId ?? defaultLedgerId ?? ledgers[0]?.id ?? "",
  );
  const ledger = ledgers.find((l) => l.id === ledgerId);
  const categories = ledger?.categories ?? [];

  const [scopeKind, setScopeKind] = useState<ScopeKind | null>(seed?.scope.kind ?? null);
  const [everyday, setEveryday] = useState(
    seed?.scope.kind === "total" ? !!seed.scope.everydayOnly : true,
  );
  const [categoryIds, setCategoryIds] = useState<string[]>(
    seed?.scope.kind === "categories" ? seed.scope.categoryIds : [],
  );
  const [query, setQuery] = useState(seed?.scope.kind === "keyword" ? seed.scope.query : "");

  const presets = availablePresets(today);
  const [periodChoice, setPeriodChoice] = useState<PeriodChoice | null>(
    seed ? (presetOf(seed.period, today) ?? "custom") : null,
  );
  const [customStart, setCustomStart] = useState(seed?.period.start ?? today);
  const [customEnd, setCustomEnd] = useState(seed?.period.end ?? "");

  const [limitKind, setLimitKind] = useState<"amount" | "percent" | null>(
    seed ? (seed.target.kind === "amount" ? "amount" : "percent") : null,
  );
  const [amount, setAmount] = useState(
    seed?.target.kind === "amount" ? String(seed.target.amount) : "",
  );
  const [currency, setCurrency] = useState(seed?.currency ?? ledger?.defaultCurrency ?? "");
  const [baseline, setBaseline] = useState<GoalBaseline>(
    seed?.target.kind === "relative" ? seed.target.baseline : "previous",
  );
  const [percent, setPercent] = useState(
    seed?.target.kind === "relative" ? String(seed.target.percent) : "80",
  );
  const [confirmDelete, setConfirmDelete] = useState(false);

  const period: GoalPeriod | null =
    periodChoice === null
      ? null
      : periodChoice === "custom"
        ? { kind: "custom", start: customStart, end: customEnd }
        : resolvePreset(periodChoice, today);
  // A saved goal keeps its period while it's still the choice.
  const shownPeriod =
    fixedPeriod ??
    (seed &&
    periodChoice === (presetOf(seed.period, today) ?? "custom") &&
    periodChoice !== "custom"
      ? seed.period
      : period);
  const relativeOk = !!shownPeriod && canBeRelative(shownPeriod);
  const percentMode = limitKind === "percent" && relativeOk;

  const scope: GoalScope | null =
    scopeKind === "total"
      ? { kind: "total", everydayOnly: everyday }
      : scopeKind === "categories"
        ? { kind: "categories", categoryIds }
        : scopeKind === "keyword"
          ? { kind: "keyword", query }
          : null;

  const draft: GoalInput | null =
    scope && shownPeriod && limitKind
      ? {
          ledgerId,
          scope,
          currency,
          period: shownPeriod,
          target: percentMode
            ? { kind: "relative", percent: Number(percent.replace(",", ".")), baseline }
            : { kind: "amount", amount: parseAmount(amount) },
        }
      : null;
  const error = draft ? validateGoal(draft, today, { isNew: !editing && !joining }) : null;

  // What the limit step shows for reference, whichever kind of limit; for a whole period
  // these are also a percentage's baselines ("year": the year before and a year earlier
  // are the same year, so only one).
  const references = shownPeriod ? limitReferences(shownPeriod, today) : [];
  const baselines: GoalBaseline[] = references.flatMap((ref) =>
    ref.key === "lastMonth" ? [] : [ref.key],
  );
  const { spent, complete, firstMonth } = useReferenceSpent({
    ledger,
    scope,
    currency,
    references,
    today,
  });
  // A percentage of a span the log only has part of a record for would be far too low
  // a limit, so those baselines are greyed out for new goals (an edited goal keeps its own).
  const blocked = (b: GoalBaseline) => {
    const ref = references.find((x) => x.key === b);
    const own = editing && seed?.target.kind === "relative" && seed.target.baseline === b;
    return !!ref && !own && isPartlyCovered(ref, firstMonth);
  };
  const percentBlocked = relativeOk && baselines.length > 0 && baselines.every(blocked);
  const pace = shownPeriod ? paceFrom(references, complete, shownPeriod, today) : null;
  const pickPercent = (kind: "amount" | "percent") => {
    setLimitKind(kind);
    if (kind === "percent" && blocked(baseline)) {
      const open = baselines.find((b) => !blocked(b));
      if (open) setBaseline(open);
    }
  };

  const flow: Step[] = [
    ...(editing || ledgers.length < 2 ? [] : (["log"] as Step[])),
    "count",
    ...(fixedPeriod ? [] : (["when"] as Step[])),
    "limit",
    ...(percentMode ? (["compare"] as Step[]) : []),
    ...(frame ? [] : (["check"] as Step[])),
  ];
  const ownLabels = flow
    .filter((s) => s !== "compare")
    .map((s) => LABELS[s as keyof typeof LABELS]);
  const labels = frame ? [...frame.before, frame.label, ...frame.after] : ownLabels;
  const [step, setStep] = useState<Step>(
    editing ? "check" : startAtEnd ? flow[flow.length - 1] : flow[0],
  );
  const at = Math.max(0, flow.indexOf(step));
  const lastInFrame = !!frame && at === flow.length - 1;
  const shownIndex = frame
    ? frame.before.length
    : ownLabels.indexOf(LABELS[(step === "compare" ? "limit" : step) as keyof typeof LABELS]);
  useEffect(() => {
    onStep?.(shownIndex, labels.length);
  }, [shownIndex, labels.length, onStep]);
  const go = (to: Step) => setStep(to);

  const stepOk: Record<Step, boolean> = {
    log: !!ledger,
    count:
      scopeKind === "total" ||
      (scopeKind === "categories" && categoryIds.length > 0) ||
      (scopeKind === "keyword" && !!parseQuery(query)),
    when: !!shownPeriod && (periodChoice !== "custom" || (!!customStart && !!customEnd)),
    limit:
      limitKind === "percent"
        ? relativeOk && !percentBlocked
        : limitKind === "amount" && parseAmount(amount) > 0,
    compare:
      Number(percent.replace(",", ".")) > 0 && (spent[baseline] ?? 0) > 0 && !blocked(baseline),
    check: !!draft && !error,
  };

  const next = () => {
    if (step === "check" || lastInFrame) {
      if (draft && !error) onSave(draft);
      return;
    }
    go(flow[at + 1]);
  };

  let body: ReactNode = null;
  switch (step) {
    case "log":
      body = (
        <>
          <h3 className="Wizard__question">Which log?</h3>
          <ChoiceCards
            aria-label="Log"
            value={ledgerId || null}
            onChange={(id) => {
              setLedgerId(id);
              setCategoryIds([]);
              const picked = ledgers.find((l) => l.id === id);
              if (picked) setCurrency(picked.defaultCurrency);
            }}
            options={ledgers.map((l) => ({
              id: l.id,
              title: <span className="keep-case">{l.title}</span>,
              lines: [
                `${(l.memberUids?.length ?? 1) > 1 ? `shared with ${(l.memberUids?.length ?? 1) - 1}` : "just you"} · ${l.defaultCurrency}`,
              ],
            }))}
          />
          <p className="Wizard__hint">
            Goals are only yours, even on a shared log. There they count everyone's spending, like
            the log's budgets.
          </p>
        </>
      );
      break;

    case "count":
      body = (
        <>
          <h3 className="Wizard__question">What counts?</h3>
          <ChoiceCards
            aria-label="What counts"
            value={scopeKind}
            onChange={setScopeKind}
            options={[
              { id: "total", title: "total", lines: ["everything spent in this log"] },
              { id: "categories", title: "categories", lines: ["one or more of its categories"] },
              { id: "keyword", title: "keyword", lines: ["entries that match a search"] },
            ]}
          />
          {scopeKind === "total" && (
            <Switch
              className="GoalWizard__detail"
              label="everyday only"
              hint="leave out fixed costs (rent, bills)"
              checked={everyday}
              onChange={setEveryday}
            />
          )}
          {scopeKind === "categories" && (
            <div className="GoalWizard__detail GoalWizard__checks">
              {entryCategories(categories).map((c) => (
                <Check
                  key={c.id}
                  checked={categoryIds.includes(c.id)}
                  onChange={(on) =>
                    setCategoryIds((ids) => (on ? [...ids, c.id] : ids.filter((x) => x !== c.id)))
                  }
                >
                  {c.name}
                </Check>
              ))}
            </div>
          )}
          {scopeKind === "keyword" && ledger && (
            <KeywordPreview ledger={ledger} query={query} onQuery={setQuery} today={today} />
          )}
        </>
      );
      break;

    case "when":
      body = (
        <>
          <h3 className="Wizard__question">When?</h3>
          <div role="radiogroup" aria-label="When" className="GoalWizard__periods">
            {[...presets, "custom" as const].map((p) => {
              const chosen = periodChoice === p;
              const range =
                p === "custom" ? "" : periodLabel(resolvePreset(p, today), today, prefs);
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
                  <span className="GoalWizard__periodRange">{range}</span>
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
                min={editing ? undefined : earliestGoalStart(today)}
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
          {error && (error === "period" || error === "start" || error === "length") && (
            <p className="error-message">! {ERRORS[error]}</p>
          )}
        </>
      );
      break;

    case "limit":
      body = (
        <>
          <h3 className="Wizard__question">How much?</h3>
          {shownPeriod && (
            <LimitReferences
              references={references}
              spent={spent}
              complete={complete}
              firstMonth={firstMonth}
              period={shownPeriod}
              currency={currency}
              today={today}
            />
          )}
          {pace && (
            <div className="GoalWizard__suggestions">
              <p className="GoalWizard__referenceLabel">
                suggested limits, from {pace.source}&apos;s pace
              </p>
              <div className="GoalWizard__suggestionRow">
                {suggestedLimits(pace.base).map((sug) => (
                  <button
                    key={sug.label}
                    type="button"
                    className={cx("GoalWizard__suggestion", {
                      "GoalWizard__suggestion--on":
                        limitKind === "amount" && parseAmount(amount) === sug.amount,
                    })}
                    onClick={() => {
                      setLimitKind("amount");
                      setAmount(String(sug.amount));
                    }}
                  >
                    <span>{sug.label}</span>
                    <strong>{formatAmount(sug.amount, currency)}</strong>
                  </button>
                ))}
              </div>
            </div>
          )}
          <ChoiceCards
            aria-label="Limit"
            value={limitKind}
            onChange={pickPercent}
            options={[
              { id: "amount", title: "an amount", lines: ["spend under a figure you pick"] },
              {
                id: "percent",
                title: "a percentage",
                disabled: !relativeOk || percentBlocked,
                lines: [
                  !relativeOk
                    ? "for a whole month, quarter or year"
                    : percentBlocked
                      ? `the log only has data from ${monthWord(firstMonth!, today)}: pick an amount`
                      : "of what you spent before: pick what next",
                ],
              },
            ]}
          />
          {limitKind === "amount" && (
            <Amount
              className="GoalWizard__detail"
              label="spend under"
              value={amount}
              onChange={setAmount}
              currency={currency}
              onCurrencyChange={setCurrency}
              extraCurrencies={ledger ? [ledger.defaultCurrency] : undefined}
              inputMode="decimal"
              hint={`Only ${currency} counts toward it.${amountShare(
                parseAmount(amount),
                references[0],
                spent,
                shownPeriod,
                today,
                isPartlyCovered(references[0] ?? { start: "", end: "" }, firstMonth) ? pace : null,
              )}`}
            />
          )}
        </>
      );
      break;

    case "compare": {
      const limit = (spent[baseline] ?? 0) * (Number(percent.replace(",", ".")) / 100);
      const notOver =
        baseline === "previous" && shownPeriod
          ? (baselineRange(shownPeriod, "previous")?.end ?? "") >= today
          : false;
      body = (
        <>
          <h3 className="Wizard__question">Compared with…</h3>
          <ChoiceCards
            aria-label="Compared with"
            value={baseline}
            onChange={setBaseline}
            options={baselines.map((b) => {
              const range = shownPeriod ? baselineRange(shownPeriod, b) : null;
              const value = spent[b];
              return {
                id: b,
                title: range ? periodLabel({ kind: shownPeriod!.kind, ...range }, today, prefs) : b,
                disabled: blocked(b),
                lines: blocked(b)
                  ? [`only has data from ${monthWord(firstMonth!, today)}: pick an amount instead`]
                  : [
                      `${b === "previous" ? "the one before" : "the same time a year before"} · ${
                        value === undefined ? "…" : formatAmount(value, currency)
                      }${range && range.end >= today ? " so far" : ""}`,
                    ],
              };
            })}
          />
          <Field
            className="GoalWizard__detail"
            label="spend at most (%)"
            inputMode="decimal"
            value={percent}
            onChange={(e) => setPercent(e.target.value)}
            hint={
              (spent[baseline] ?? 0) > 0
                ? `That's ${formatAmount(Math.round(limit * 100) / 100, currency)}.${
                    notOver ? " It settles once that period is over." : ""
                  }`
                : spent[baseline] === undefined
                  ? "…"
                  : `Nothing was spent in ${currency} then, so there's nothing to take a percentage of.`
            }
          />
        </>
      );
      break;
    }

    case "check": {
      const relativeLimitText = (pct: number) => {
        const base = spent[baseline];
        const of = shownPeriod ? baselineRange(shownPeriod, baseline) : null;
        const name =
          of && shownPeriod ? periodLabel({ kind: shownPeriod.kind, ...of }, today, prefs) : "";
        return base && base > 0
          ? `${pct}% of ${name} · ${formatAmount(Math.round(base * pct) / 100, currency)}`
          : `${pct}% of ${name}`;
      };
      body = (
        <>
          <h3 className="Wizard__question">Look right?</h3>
          {draft && (
            <p className="GoalWizard__sentence">{goalSentence(draft, categories, today)}</p>
          )}
          <dl className="GoalWizard__review">
            {[
              {
                label: "log",
                value: <span className="keep-case">{ledger?.title ?? "…"}</span>,
                to: editing ? null : ("log" as Step),
              },
              {
                label: "counting",
                value: scope ? scopeLabel(scope, categories) : "…",
                to: "count" as Step,
              },
              {
                label: "when",
                value: shownPeriod ? periodLabel(shownPeriod, today, prefs) : "…",
                to: fixedPeriod ? null : ("when" as Step),
              },
              {
                label: "limit",
                value: draft
                  ? draft.target.kind === "amount"
                    ? formatAmount(draft.target.amount, currency)
                    : relativeLimitText(draft.target.percent)
                  : "…",
                to: "limit" as Step,
              },
            ]
              .filter((row) => row.to !== "log" || flow.includes("log"))
              .map((row) => (
                <div key={row.label} className="GoalWizard__reviewRow">
                  <dt>{row.label}</dt>
                  <dd>{row.value}</dd>
                  {row.to && (
                    <button
                      type="button"
                      className="GoalWizard__change"
                      onClick={() => go(row.to!)}
                    >
                      change
                    </button>
                  )}
                </div>
              ))}
          </dl>
          {error && <p className="error-message">! {ERRORS[error]}</p>}
          <p className="Wizard__hint">
            One-offs never count. You'll hear how it went the day after it ends, so late entries
            still count.
          </p>
          {cantDelete && <p className="Wizard__hint">{cantDelete}</p>}
          {onDelete &&
            (confirmDelete ? (
              <div className="GoalWizard__delete">
                <p>Delete this goal? It's gone for good.</p>
                <div className="ButtonRow">
                  <Button
                    text="keep it"
                    variant="secondary"
                    onClick={() => setConfirmDelete(false)}
                  />
                  <Button text="delete" variant="danger" disabled={busy} onClick={onDelete} />
                </div>
              </div>
            ) : (
              <Button
                className="GoalWizard__deleteButton"
                text="delete goal"
                variant="secondary"
                onClick={() => setConfirmDelete(true)}
              />
            ))}
        </>
      );
      break;
    }
  }

  return (
    <Wizard
      className="GoalWizard"
      labels={labels}
      stepIndex={shownIndex}
      onBack={() => (at > 0 ? go(flow[at - 1]) : onCancel())}
      onCancel={onCancel}
      cancelText={frame ? "back" : "cancel"}
      onNext={next}
      nextText={step === "check" ? (editing ? "save" : "save goal") : "next"}
      nextDisabled={!stepOk[step] || (lastInFrame && (!draft || !!error))}
      busy={busy}
    >
      {fixedPeriod && step === flow[0] && shownPeriod && (
        <p className="GoalWizard__fixed">
          <span>when</span>
          <strong>{periodLabel(shownPeriod, today, prefs)}, the circle's</strong>
        </p>
      )}
      {body}
      {lastInFrame && error && <p className="error-message">! {ERRORS[error]}</p>}
    </Wizard>
  );
};

/**
 * How far before the references the wizard looks for the log's record: a log with any
 * data in the year before them counts as on record from then.
 */
const RECORD_LOOKBACK_MONTHS = 12;

/** What the complete months of a reference came to: whole months the log has a record of. */
type CompleteSpan = { start: string; end: string; spent: number };
type CompleteSpans = Partial<Record<LimitReference["key"], CompleteSpan | null>>;

/** "october", or "october 2025" outside this year. */
const monthWord = (month: string, today: string) =>
  periodLabel({ kind: "month", start: `${month}-01`, end: `${month}-28` }, today);

/** Whole months as a phrase: "november", "oct–nov", "jan–nov 2025". */
const spanWord = (span: { start: string; end: string }, today: string) =>
  span.start.slice(0, 7) === span.end.slice(0, 7)
    ? monthWord(span.start.slice(0, 7), today)
    : periodLabel({ kind: "quarter", ...span }, today);

/** "the year", "the quarter", "the month": a reference span by its kind. */
const SPAN_NOUN: Partial<Record<GoalPeriod["kind"], string>> = {
  month: "the month",
  quarter: "the quarter",
  year: "the year",
};

/**
 * The pace the step suggests limits from, over the goal's days: the complete months of
 * the first reference that has any (the period before, then a year before), else the last
 * whole month, as a daily rate. Null with no complete month that spent anything.
 */
const paceFrom = (
  references: LimitReference[],
  complete: CompleteSpans,
  period: GoalPeriod,
  today: string,
): { base: number; source: string } | null => {
  // The references in order, then the last whole month (read for this even when it isn't one).
  const keys = [...references.map((ref) => ref.key), "lastMonth" as const];
  for (const key of keys) {
    const span = complete[key];
    if (span && span.spent > 0)
      return { base: atThatPace(span.spent, span, period), source: spanWord(span, today) };
  }
  return null;
};

/** What a reference is called: "november, the one before". */
const referenceName = (ref: LimitReference, kind: GoalPeriod["kind"], today: string) => {
  const name = periodLabel(
    { kind: ref.key === "lastMonth" ? "month" : kind, start: ref.start, end: ref.end },
    today,
  );
  // A year before always says which year: "january 2026", not a bare "january".
  const named =
    ref.key === "lastYear" && !name.includes(ref.start.slice(0, 4))
      ? `${name} ${ref.start.slice(0, 4)}`
      : name;
  const what = {
    previous: "the one before",
    lastYear: "a year before",
    lastMonth: "the last whole month",
  }[ref.key];
  return `${named}, ${what}`;
};

/**
 * The limit step's reference point, whichever kind of limit: what counts came to in the
 * period before (and a year before), or, for periods a percentage can't take, in the
 * last whole month, with what that pace comes to over the goal's days.
 */
const LimitReferences = ({
  references,
  spent,
  complete,
  firstMonth,
  period,
  currency,
  today,
}: {
  references: LimitReference[];
  spent: Partial<Record<LimitReference["key"], number>>;
  complete: CompleteSpans;
  firstMonth: string | null;
  period: GoalPeriod;
  currency: string;
  today: string;
}) => {
  if (references.length === 0) return null;
  const days = daysBetween(period.start, period.end);
  return (
    <div className="GoalWizard__reference" aria-live="polite">
      <p className="GoalWizard__referenceLabel">for reference, what counts came to</p>
      <ul>
        {references.map((ref) => {
          const value = spent[ref.key];
          return (
            <li key={ref.key}>
              <span>{referenceName(ref, period.kind, today)}</span>
              <span className="GoalWizard__referenceValue">
                {value === undefined
                  ? "…"
                  : value === 0
                    ? `nothing in ${currency}`
                    : `${formatAmount(value, currency)}${ref.end >= today ? " so far" : ""}`}
              </span>
              {isPartlyCovered(ref, firstMonth) && value !== undefined && (
                // Only part of it is on record: say so, and what a full one comes to.
                <span className="GoalWizard__referencePace">
                  {(() => {
                    const span = complete[ref.key];
                    const from = `data from ${monthWord(firstMonth!, today)}`;
                    if (!span || !(span.spent > 0)) return `only ${from}`;
                    const full = atThatPace(span.spent, span, ref);
                    return `${from} · at ${spanWord(span, today)}'s pace, about ${formatAmount(
                      roundFigure(full),
                      currency,
                    )} for ${SPAN_NOUN[period.kind] ?? "it"}`;
                  })()}
                </span>
              )}
              {ref.key === "lastMonth" && value !== undefined && value > 0 && (
                <span className="GoalWizard__referencePace">
                  at that pace, about{" "}
                  {formatAmount(Math.round(atThatPace(value, ref, period)), currency)} over{" "}
                  {days === 1 ? "this day" : `these ${days} days`}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
};

/** " That's 82% of november." under the amount, against the first reference. */
const amountShare = (
  amount: number,
  ref: LimitReference | undefined,
  spent: Partial<Record<LimitReference["key"], number>>,
  period: GoalPeriod | null,
  today: string,
  /** When the first reference is only partly on record: compare with its pace instead. */
  partPace: { base: number; source: string } | null,
): string => {
  if (partPace) {
    return amount > 0 && partPace.base > 0
      ? ` That's ${Math.round((amount / partPace.base) * 100)}% of ${partPace.source}'s pace.`
      : "";
  }
  const value = ref ? spent[ref.key] : undefined;
  if (!ref || !period || !value || !(amount > 0)) return "";
  const base = ref.key === "lastMonth" ? atThatPace(value, ref, period) : value;
  if (!(base > 0)) return "";
  const name = periodLabel(
    { kind: ref.key === "lastMonth" ? "month" : period.kind, start: ref.start, end: ref.end },
    today,
  );
  const pct = Math.round((amount / base) * 100);
  return ref.key === "lastMonth"
    ? ` That's ${pct}% of ${name}'s pace.`
    : ` That's ${pct}% of ${name}${ref.end >= today ? " so far" : ""}.`;
};

/**
 * What the limit step's references came to (the period before and a year before, which
 * are also a percentage's baselines, or the last whole month): read from those months'
 * summaries, or a keyword goal's entries.
 */
const useReferenceSpent = ({
  ledger,
  scope,
  currency,
  references,
  today,
}: {
  ledger: Ledger | undefined;
  scope: GoalScope | null;
  currency: string;
  references: LimitReference[];
  today: string;
}): {
  spent: Partial<Record<LimitReference["key"], number>>;
  complete: CompleteSpans;
  /** The log's first month with any data, as far as these reads (and its creation) show. */
  firstMonth: string | null;
} => {
  // Also the last whole month, when it isn't a reference: the pace suggestions fall back
  // to it when no reference has a whole month on record (paceFrom).
  const lastMonth = limitReferences({ kind: "rest", start: today, end: today }, today)[0];
  const ranges = [
    ...references.map((ref) => [ref.key, ref] as const),
    ...(references.some((ref) => ref.key === "lastMonth")
      ? []
      : [[lastMonth.key, lastMonth] as const]),
  ];
  const months = ranges.flatMap(([, r]) => monthsOf(r.start, r.end)).sort();
  const from = months[0] ?? "0000-00";
  const to = months[months.length - 1] ?? "0000-00";
  const keyword = scope?.kind === "keyword";
  const enabled = ranges.length > 0 && !!scope;
  const summaries = useLedgerMonths({
    ledgerId: enabled && !keyword ? ledger?.id : undefined,
    from,
    to,
  });
  const entries = useLedgerEntriesBetween({
    ledgerId: ledger?.id,
    from,
    to,
    enabled: enabled && keyword,
  });
  // The year before those months, only to see whether the log's record reaches back past
  // them: spending imported from before the log was made can sit there with quiet months
  // after it, and must still count as on record. A plain range on month docs (at most 12).
  const before = useLedgerMonths({
    ledgerId: enabled ? ledger?.id : undefined,
    from: shiftMonthKey(from, -RECORD_LOOKBACK_MONTHS),
    to: shiftMonthKey(from, -1),
  });
  const source = keyword ? entries : summaries;
  if (!enabled || !scope || !source.isSuccess || !before.isSuccess)
    return { spent: {}, complete: {}, firstMonth: null };
  const fixedIds = fixedIdsOf(ledger?.categories ?? []);
  const categories = ledger?.categories ?? [];
  const between = (range: { start: string; end: string }) =>
    spentBetween({
      ...range,
      scope,
      currency,
      byMonth: keyword ? {} : summaries.byMonth,
      fixedIds,
      keyword: keyword
        ? {
            entries: entries.data,
            categoryName: (id) => resolveCategory(id, categories).name,
          }
        : undefined,
    });

  // The log's record starts at its first month with any data here or in the year before
  // (imports can reach back before the log was made), or the month it was made, whichever
  // is earlier.
  const dataMonths = [
    ...(keyword
      ? entries.data.map((e) => e.month)
      : Object.keys(summaries.byMonth).filter((m) => summaries.byMonth[m])),
    ...Object.keys(before.byMonth).filter((m) => before.byMonth[m]),
  ];
  const created = ledger?.createdAt?.toDate
    ? dayjs(ledger.createdAt.toDate()).format("YYYY-MM")
    : null;
  const firstMonth = [...dataMonths, ...(created ? [created] : [])].sort()[0] ?? null;

  return {
    spent: Object.fromEntries(ranges.map(([b, r]) => [b, between(r)])),
    complete: Object.fromEntries(
      ranges.map(([b, r]) => {
        const span = completeSpan(r, firstMonth, today);
        return [b, span ? { ...span, spent: between(span) } : null];
      }),
    ),
    firstMonth,
  };
};

/** The keyword step's search line, and what it finds in the last three months. */
const KeywordPreview = ({
  ledger,
  query,
  onQuery,
  today,
}: {
  ledger: Ledger;
  query: string;
  onQuery: (q: string) => void;
  today: string;
}) => {
  const { formatShortDate } = useDateFormat();
  const month = today.slice(0, 7);
  const from = shiftMonth(month, -2);
  const entries = useLedgerEntriesBetween({ ledgerId: ledger.id, from, to: month });
  const parsed = parseQuery(query);
  const found = useMemo(() => {
    if (!parsed || !entries.isSuccess) return null;
    return entries.data
      .filter((e) =>
        entryMatches(parsed, e, resolveCategory(e.categoryId, ledger.categories ?? []).name),
      )
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [parsed, entries.isSuccess, entries.data, ledger.categories]);
  const since = formatShortDate(dayjs(`${from}-01`)).toLowerCase();

  return (
    <div className="GoalWizard__detail GoalWizard__keyword">
      <Field
        label="look for"
        value={query}
        onChange={(e) => onQuery(e.target.value)}
        placeholder="coffee OR cafe -beans"
        autoComplete="off"
        hint='Works like search: notes, categories and who logged it. "blue bottle" for a phrase, OR for either, - to leave out.'
      />
      {parsed && (
        <p className="GoalWizard__found" aria-live="polite">
          {found === null
            ? "…"
            : found.length === 0
              ? `Nothing since ${since} matches yet.`
              : `${found.length} ${found.length === 1 ? "entry" : "entries"} since ${since} match, like: `}
          {found && found.length > 0 && (
            <span className="GoalWizard__examples">
              {found
                .slice(0, 3)
                .map(
                  (e) =>
                    `${e.note || resolveCategory(e.categoryId, ledger.categories ?? []).name} ${formatAmount(e.amount, e.currency)}`,
                )
                .join(" · ")}
            </span>
          )}
        </p>
      )}
    </div>
  );
};
