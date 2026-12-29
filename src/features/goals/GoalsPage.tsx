import { useCallback, useState } from "react";
import { useSearchParams } from "react-router-dom";

import Button from "@/components/Button";
import Modal from "@/components/Modal";
import SectionLabel from "@/components/SectionLabel";
import TitleBar from "@/components/TitleBar";
import { LoadingDots } from "@/components/LoadingDots";
import { useCurrentUser } from "@/contexts";
import { useGetMyLedgers } from "@/hooks/useGetMyLedgers";
import { useGoalMutations, useGoals } from "@/hooks/useGoals";
import { useNow } from "@/hooks/useNow";
import { useToastContext } from "@/hooks/useToastContext";
import type { Goal, GoalInput } from "@/types/goal";
import type { Ledger } from "@/types/ledger";
import { isArchived } from "@/utils/archivedLogs";
import { todayInTz } from "@/utils/ledger";
import { personalLedgerId } from "@/utils/personalLedger";
import { reportError } from "@/utils/reportError";
import { MAX_OPEN_GOALS } from "../../../functions/src/goalPlan";
import { goalCircleIds } from "../../../functions/src/circlePlan";
import { linkedNote } from "@/features/circles/circleWords";
import { CirclesSection } from "@/features/circles/CirclesSection";
import { useCirclesAndInvites } from "@/hooks/useCircles";
import { NewCircleSheet } from "@/features/circles/CircleRoute";
import { GoalRow, PastGoalRow } from "./GoalRow";
import { GoalWizard } from "./GoalWizard";

import "./Goals.scss";

type Sheet = { kind: "new" } | { kind: "edit"; goal: Goal } | null;

/**
 * Your goals (mockups: GoalsPage): open ones ending soonest first, each with how it's
 * going, then past ones and how they went. "+ new goal" opens the wizard in a sheet;
 * an open goal opens it on its check step to change or delete it. /goals?new opens it
 * straight away (home's "+ new goal"), and /goals?goal={id} opens that goal (a circle's
 * "your goal"). A goal in circles says which, keeps their days, and can't be deleted
 * until it's out of them.
 */
export const GoalsPage = () => {
  const { user } = useCurrentUser();
  const now = useNow();
  const today = todayInTz(user?.timezone, now.valueOf());
  const { open, past, isLoading } = useGoals(user?.id);
  const { ledgers, isLoading: ledgersLoading } = useGetMyLedgers();
  const [sheet, setSheet] = useState<Sheet>(null);
  const [step, setStep] = useState<{ index: number; count: number } | null>(null);
  const { createGoal, updateGoal, deleteGoal } = useGoalMutations(user?.id);
  const { showToast } = useToastContext();

  const ledgerOf = (id: string) => ledgers.find((l) => l.id === id);
  // Logs a new goal can go on: the ones not archived.
  const choosable = ledgers.filter((l) => !isArchived(user, l.id));
  const showLog = new Set(open.map((g) => g.ledgerId)).size > 1 || choosable.length > 1;
  const full = open.length >= MAX_OPEN_GOALS;

  // Home's "+ new goal" links to /goals?new: the wizard is open while the param is there
  // (once the logs are in), and closing it drops the param so back doesn't reopen it.
  const [params, setParams] = useSearchParams();
  const wantsNew =
    params.has("new") && !isLoading && !ledgersLoading && choosable.length > 0 && !full;
  const linkedGoal = params.get("goal");
  const wantsGoal = linkedGoal && !isLoading ? open.find((g) => g.id === linkedGoal) : undefined;
  const shown: Sheet =
    sheet ?? (wantsNew ? { kind: "new" } : wantsGoal ? { kind: "edit", goal: wantsGoal } : null);
  const circles = useCirclesAndInvites();
  // Its circles' names (those still listed: ended ones stay on the goal as history).
  const circlesOf = (goal: Goal) =>
    goalCircleIds(goal)
      .map((id) => circles.circles.find((c) => c.id === id)?.title)
      .filter((t): t is string => !!t);
  // /goals?circle=new opens the new-circle wizard (home's and the empty state's links).
  const [newCircle, setNewCircle] = useState(false);
  const circleOpen = newCircle || params.get("circle") === "new";
  const closeCircle = () => {
    setNewCircle(false);
    if (params.has("circle")) setParams((p) => (p.delete("circle"), p), { replace: true });
  };
  const onStep = useCallback((index: number, count: number) => setStep({ index, count }), []);
  const close = () => {
    setSheet(null);
    setStep(null);
    if (params.has("new") || params.has("goal")) {
      setParams((p) => (p.delete("new"), p.delete("goal"), p), { replace: true });
    }
  };
  const save = async (input: GoalInput) => {
    try {
      if (shown?.kind === "edit") await updateGoal.mutate({ id: shown.goal.id, input });
      else await createGoal.mutate(input);
      close();
    } catch (err) {
      reportError(err, { feature: "goals", action: shown?.kind === "edit" ? "edit" : "create" });
      showToast("Couldn't save the goal. Try again in a moment.");
    }
  };
  const remove = async (goal: Goal) => {
    try {
      await deleteGoal.mutate({ id: goal.id, open: !goal.result });
      close();
    } catch (err) {
      reportError(err, { feature: "goals", action: "delete" });
      showToast("Couldn't delete the goal. Try again in a moment.");
    }
  };

  const busy = createGoal.isLoading || updateGoal.isLoading || deleteGoal.isLoading;
  const loading = isLoading || ledgersLoading;

  return (
    <div className="Window GoalsPage">
      <TitleBar title="goals" meta={loading ? undefined : `${open.length} open`}>
        {!full && choosable.length > 0 && (
          <TitleBar.Action label="new goal" glyph="+" onClick={() => setSheet({ kind: "new" })} />
        )}
      </TitleBar>

      {loading ? (
        <p className="GoalsPage__loading">
          loading
          <LoadingDots label="" />
        </p>
      ) : (
        <>
          <section aria-labelledby="goals-open">
            <SectionLabel id="goals-open" count={open.length || undefined}>
              open
            </SectionLabel>
            {open.length === 0 ? (
              <div className="GoalsPage__empty">
                <p>
                  A goal is a spending limit for a while: a month, a year, or dates you pick. Count
                  a whole log, a few categories, or anything a search finds.
                </p>
                {choosable.length > 0 && (
                  <Button text="set a goal" onClick={() => setSheet({ kind: "new" })} />
                )}
              </div>
            ) : (
              <ul className="GoalList">
                {open.map((goal) => (
                  <GoalRow
                    key={goal.id}
                    goal={goal}
                    ledger={ledgerOf(goal.ledgerId)}
                    today={today}
                    showLog={showLog}
                    circles={circlesOf(goal)}
                    onOpen={
                      ledgerOf(goal.ledgerId) ? () => setSheet({ kind: "edit", goal }) : undefined
                    }
                  />
                ))}
              </ul>
            )}
            {full && (
              <p className="Wizard__hint">
                That's {MAX_OPEN_GOALS} open goals, the most at once. One can go when another ends.
              </p>
            )}
          </section>

          {!circles.isLoading && (
            <CirclesSection
              circles={circles.circles}
              invites={circles.invites}
              today={today}
              // At the most open goals, one of them can still go into a new circle.
              onNew={
                choosable.length > 0 && (!full || open.length > 0)
                  ? () => setNewCircle(true)
                  : undefined
              }
            />
          )}

          {past.length > 0 && (
            <section aria-labelledby="goals-past">
              <SectionLabel id="goals-past" count={past.length}>
                past
              </SectionLabel>
              <ul className="GoalList GoalList--past">
                {past.map((goal) => (
                  <PastGoalRow
                    key={goal.id}
                    goal={goal}
                    ledger={ledgerOf(goal.ledgerId)}
                    today={today}
                  />
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {circleOpen && !loading && choosable.length > 0 && <NewCircleSheet onClose={closeCircle} />}

      {shown && (
        <GoalSheet
          sheet={shown}
          step={step}
          ledgers={choosable}
          editLedger={shown.kind === "edit" ? ledgerOf(shown.goal.ledgerId) : undefined}
          defaultLedgerId={user ? personalLedgerId(user.userId) : undefined}
          today={today}
          busy={busy}
          onStep={onStep}
          onClose={close}
          onSave={save}
          circles={shown.kind === "edit" ? circlesOf(shown.goal) : []}
          linked={shown.kind === "edit" && goalCircleIds(shown.goal).length > 0}
          onDelete={shown.kind === "edit" ? () => remove(shown.goal) : undefined}
        />
      )}
    </div>
  );
};

const GoalSheet = ({
  sheet,
  step,
  ledgers,
  editLedger,
  defaultLedgerId,
  today,
  busy,
  onStep,
  onClose,
  onSave,
  onDelete,
  circles,
  linked,
}: {
  circles: ReadonlyArray<string>;
  /** In circles (some maybe not listed any more): days fixed, and no delete. */
  linked: boolean;
  sheet: NonNullable<Sheet>;
  step: { index: number; count: number } | null;
  ledgers: ReadonlyArray<Ledger>;
  editLedger: Ledger | undefined;
  defaultLedgerId?: string;
  today: string;
  busy: boolean;
  onStep: (index: number, count: number) => void;
  onClose: () => void;
  onSave: (input: GoalInput) => void;
  onDelete?: () => void;
}) => {
  const editing = sheet.kind === "edit";
  const title = editing
    ? "goal"
    : `new goal${step ? ` · step ${step.index + 1} of ${step.count}` : ""}`;
  return (
    <Modal isOpen onClose={onClose} disabled={busy} className="GoalSheet">
      <Modal.Header title={title} />
      <Modal.Body>
        <GoalWizard
          ledgers={editing && editLedger ? [editLedger] : ledgers}
          goal={editing ? sheet.goal : undefined}
          defaultLedgerId={
            ledgers.some((l) => l.id === defaultLedgerId) ? defaultLedgerId : undefined
          }
          today={today}
          busy={busy}
          onStep={onStep}
          onCancel={onClose}
          onSave={onSave}
          onDelete={linked ? undefined : onDelete}
          fixedPeriod={linked && editing ? sheet.goal.period : undefined}
          cantDelete={linked ? linkedNote(circles) : undefined}
        />
      </Modal.Body>
    </Modal>
  );
};
