import { ReactNode, useState } from "react";
import { LoadingDots } from "@/components/LoadingDots";
import cx from "classnames";

import Modal from "@/components/Modal";
import Button from "@/components/Button";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { CurrencyAmounts, LedgerCategory } from "@/types/ledger";
import { Currency } from "@/types/user";
import { track } from "@/utils/analytics";
import { activeCategories, sortCategories } from "@/utils/ledger";
import {
  applyCategoryOps,
  budgetDraftKey,
  budgetDraftOps,
  budgetFieldError,
  CategoryOp,
  guessFixed,
  newCategoryId,
  preferredBudgetCurrency,
} from "@/utils/ledgerCategories";
import { AcceptedPlan, BudgetWizard } from "@/features/ledger/budgetWizard/BudgetWizard";
import { reportError } from "@/utils/reportError";
import CategoryDetail from "./CategoryDetail";
import CategoryList from "./CategoryList";
import { AutosaveActions, ListDetail, WIDE_QUERY } from "./ListDetail";
import { useCategoryEdits } from "./useCategoryEdits";
import { usePinnedFits } from "./usePinnedFits";
import { LastMonthSpent } from "./lastMonthSpent";
import { TotalOp } from "@/utils/monthlyBudget";
import BudgetTotal from "./BudgetTotal";

/** The budget helper's steps: start, income, housing, saving, plan. */
const WIZARD_STEPS = 5;

type CategoryManagerProps = {
  isOpen: boolean;
  categories: ReadonlyArray<LedgerCategory>;
  /** Pre-selected currency when adding a budget. */
  defaultCurrency: Currency;
  onClose: () => void;
  /**
   * Writes edits straight away (category ops, monthly total ops, or both in one write);
   * rejects if they couldn't be saved.
   */
  onSave: (ops: CategoryOp[], totalOps: TotalOp[]) => Promise<unknown>;
  /** Resolves true if any entry uses the category (so it can only be archived). */
  checkInUse: (categoryId: string) => Promise<boolean>;
  /** How many scheduled payments each category has (for the list's fixed tag). */
  scheduleCounts?: ReadonlyMap<string, number>;
  /** A fixed category's scheduled payments section, shown in its detail. */
  renderSchedules?: (category: LedgerCategory) => ReactNode;
  /** The selected category's own split, for a log that splits costs. */
  renderSplit?: (category: LedgerCategory) => ReactNode;
  /**
   * Adds a "Make it a sublog" line under the list, for logs that can have sublogs. The
   * window closes (saving any budget being typed) before this is called.
   */
  onSublogHelp?: () => void;
  /** The log's monthly totals (Ledger.monthlyBudget). */
  totals?: CurrencyAmounts;
  /**
   * Opened to set the total in this currency (the stats page's): its field starts
   * focused, or a new one in it when it has no total yet.
   */
  focusTotal?: Currency;
  /** Which months a budget edit touches, when opened from a finished month (budgetChangeNote). */
  note?: string | null;
  /** Last month's spending, shown beside each budget for reference; null until read. */
  lastMonth?: LastMonthSpent | null;
};

/** Archive and delete are confirmed in the window first, explaining what they do. */
type Confirming =
  | { kind: "archive"; id: string }
  | { kind: "delete"; id: string; status: "checking" | "ready" | "in-use" | "failed" };

/**
 * A list of categories and one category's detail: side by side on wide screens; on
 * phones the list, then tapping a row drills into its detail with a way back. Every
 * edit saves as soon as it's made (see useCategoryEdits): no Save or Cancel.
 *
 * It is also the budget editor (there is no separate Budgets or total window): the
 * monthly total is edited above the list (across both panes on wide screens), each row
 * shows its budget and last month's spending in columns, and it leads into the budget
 * helper.
 */
export const CategoryManager = (props: CategoryManagerProps) =>
  props.isOpen ? <CategoryManagerDialog {...props} /> : null;

const CategoryManagerDialog = ({
  categories,
  defaultCurrency,
  onClose,
  onSave,
  checkInUse,
  scheduleCounts,
  renderSchedules,
  renderSplit,
  onSublogHelp,
  totals,
  focusTotal,
  note,
  lastMonth,
}: CategoryManagerProps) => {
  const wide = useMediaQuery(WIDE_QUERY);
  const edits = useCategoryEdits(categories, onSave, totals);
  const { draft, save, commitBudgets, commitTotals } = edits;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<Confirming | null>(null);
  const [mode, setMode] = useState<"categories" | "wizard">("categories");
  const [planSaved, setPlanSaved] = useState(false);
  // The wizard's step, for the sheet's header ("set a budget · step 4 of 5").
  const [wizardStep, setWizardStep] = useState(0);
  const budgetCurrency = preferredBudgetCurrency(draft, defaultCurrency);
  // The monthly total stays pinned while the list scrolls, if it leaves the list room:
  // the whole band on wide screens, its heading and fields on phones.
  const [topEl, setTopEl] = useState<HTMLDivElement | null>(null);
  const pinTotal = usePinnedFits(
    wide ? topEl : topEl?.querySelector<HTMLElement>(".BudgetTotal__head"),
  );

  const active = activeCategories(draft);
  const archived = sortCategories(draft.filter((c) => c.archived));

  // Side by side there's always a category open (the first, until another is picked
  // or the open one is deleted); on phones none is, until a row is tapped.
  const selected = draft.find((c) => c.id === selectedId) ?? (wide ? (active[0] ?? null) : null);

  const addCategory = (name: string) => {
    const id = newCategoryId(name, draft);
    save({ type: "add", id, name, fixed: guessFixed(name) });
    // Open it, so its fixed and budget settings are right there.
    setSelectedId(id);
  };

  /** Opens the delete confirmation, which first checks whether entries use it. */
  const askDelete = async (categoryId: string) => {
    const settle = (status: "ready" | "in-use" | "failed") =>
      setConfirming((c) => (c?.kind === "delete" && c.id === categoryId ? { ...c, status } : c));
    setConfirming({ kind: "delete", id: categoryId, status: "checking" });
    if (edits.isUnsavedAdd(categoryId)) return settle("ready");
    try {
      settle((await checkInUse(categoryId)) ? "in-use" : "ready");
    } catch (err) {
      reportError(err, { feature: "ledger", action: "check_category_in_use" });
      settle("failed");
    }
  };

  const archive = (categoryId: string) => {
    save({ type: "archive", id: categoryId });
    setConfirming(null);
  };

  const confirmDelete = (categoryId: string) => {
    save({ type: "delete", id: categoryId });
    track("delete_category");
    setConfirming(null);
    setSelectedId(null);
  };

  const select = (id: string | null) => {
    if (selected) commitBudgets(selected.id);
    setSelectedId(id);
  };

  const close = () => {
    commitBudgets();
    commitTotals();
    onClose();
  };

  /**
   * Done: saves what can be saved, but stays open on an amount that can't (its error is
   * showing), and takes you to it, so nothing typed is dropped without a word. Escape,
   * the backdrop and × still close (dismissing it).
   */
  const done = () => {
    const badTotal = (Object.entries(edits.totalDrafts) as [Currency, string][]).find(([, raw]) =>
      budgetFieldError(raw),
    );
    const badBudget = Object.entries(edits.budgetDrafts).find(([, raw]) => budgetFieldError(raw));
    if (!badTotal && !badBudget) return close();
    commitBudgets();
    commitTotals();
    if (badTotal) {
      // The total is above the list: back to it on phones, then to the field.
      if (!wide) setSelectedId(null);
      requestAnimationFrame(() =>
        document
          .querySelector<HTMLInputElement>(`[aria-label="monthly total in ${badTotal[0]}"]`)
          ?.focus(),
      );
    } else if (badBudget) {
      // Open its category, then focus the field showing the error.
      setSelectedId(badBudget[0].slice(0, badBudget[0].lastIndexOf(":")));
      requestAnimationFrame(() =>
        document.querySelector<HTMLInputElement>('.CategoryDetail [aria-invalid="true"]')?.focus(),
      );
    }
  };

  // The helper's plan is saved as one write: the category reset, then its budgets.
  const applyPlan = ({ resetOps, currency, amounts }: AcceptedPlan) => {
    const planned = applyCategoryOps(draft, resetOps);
    const planDrafts = Object.fromEntries(
      Object.entries(amounts).map(([id, amount]) => [
        budgetDraftKey(id, currency),
        amount > 0 ? String(amount) : "",
      ]),
    );
    save([...resetOps, ...budgetDraftOps(planned, planDrafts)]);
    setPlanSaved(true);
    setSelectedId(null);
    setMode("categories");
  };

  if (mode === "wizard") {
    return (
      <Modal isOpen onClose={close} className="CategoryManager CategoryManager--wizard">
        <Modal.Header title={`set a budget · step ${wizardStep + 1} of ${WIZARD_STEPS}`} />
        <Modal.Body>
          <BudgetWizard
            onStep={(index) => setWizardStep(index)}
            categories={draft}
            defaultCurrency={budgetCurrency}
            onCancel={() => setMode("categories")}
            onUse={applyPlan}
          />
        </Modal.Body>
      </Modal>
    );
  }

  // Above the list (across both panes when wide): which months an edit touches, the
  // monthly total, and the way into the helper.
  const budgetTop = (
    <div ref={setTopEl} className="CategoryManager__top">
      {note && <p className="BudgetNote">{note}</p>}
      <BudgetTotal
        totals={edits.draftTotals}
        drafts={edits.totalDrafts}
        categories={applyCategoryOps(draft, budgetDraftOps(draft, edits.budgetDrafts))}
        defaultCurrency={budgetCurrency}
        onChange={edits.setTotalDraft}
        onCommit={commitTotals}
        onRemove={edits.removeTotal}
        onHelper={() => {
          commitBudgets();
          commitTotals();
          setMode("wizard");
        }}
        focusCurrency={focusTotal}
        lastMonth={lastMonth}
      />
      {planSaved && (
        <p className="CategoryManager__notice" role="status">
          The helper's plan is saved. Adjust any budget below.
        </p>
      )}
    </div>
  );

  // Gone (e.g. deleted by another member) while confirming: nothing left to confirm.
  const confirmed = confirming && draft.find((c) => c.id === confirming.id);
  if (confirming && confirmed) {
    return (
      <ConfirmView
        confirming={confirming}
        category={confirmed}
        onBack={() => setConfirming(null)}
        onCloseWindow={() => {
          setConfirming(null);
          close();
        }}
        onArchive={() => archive(confirmed.id)}
        onDelete={() => confirmDelete(confirmed.id)}
        onRetry={() => void askDelete(confirmed.id)}
        scheduled={scheduleCounts?.get(confirmed.id) ?? 0}
      />
    );
  }

  return (
    <Modal
      isOpen
      onClose={close}
      className={cx("CategoryManager", {
        "CategoryManager--wide": wide,
        "CategoryManager--pinTotal": pinTotal,
      })}
    >
      <Modal.Header
        title="categories"
        back={!wide && selected ? { label: "categories", onClick: () => select(null) } : undefined}
      />
      <Modal.Body>
        {wide && budgetTop}
        <ListDetail
          wide={wide}
          list={
            <CategoryList
              active={active}
              archived={archived}
              all={draft}
              budgets={edits.budgetsShown}
              scheduleCounts={scheduleCounts}
              selectedId={wide ? (selected?.id ?? null) : null}
              onSelect={select}
              onMove={(id, toIndex) => save({ type: "move", id, toIndex })}
              onAdd={addCategory}
              top={wide ? undefined : budgetTop}
              lastMonth={lastMonth}
              onSublogHelp={
                onSublogHelp &&
                (() => {
                  close();
                  onSublogHelp();
                })
              }
            />
          }
          detail={
            selected && (
              <CategoryDetail
                key={selected.id}
                category={selected}
                all={draft}
                lastActive={!selected.archived && active.length <= 1}
                defaultCurrency={budgetCurrency}
                save={save}
                budgetDrafts={edits.budgetDrafts}
                onBudgetChange={(currency, raw) => edits.setBudgetDraft(selected.id, currency, raw)}
                onBudgetCommit={() => commitBudgets(selected.id)}
                onBudgetRemove={(currency) => edits.removeBudget(selected.id, currency)}
                onArchive={() => setConfirming({ kind: "archive", id: selected.id })}
                onDelete={() => void askDelete(selected.id)}
                scheduled={renderSchedules?.(selected)}
                split={renderSplit?.(selected)}
                lastMonth={lastMonth}
              />
            )
          }
        />

        {edits.saveFailed && (
          <p className="error-message">Couldn't save that change. Please try again.</p>
        )}
      </Modal.Body>
      <AutosaveActions
        isSaving={edits.isSaving}
        onDone={done}
        onBack={!wide && selected ? () => select(null) : undefined}
      />
    </Modal>
  );
};

/**
 * The window's confirm step for archive and delete (in place, like deleting a log from
 * its manage window): what the action does, then Back or go ahead.
 */
const ConfirmView = ({
  confirming,
  category,
  onBack,
  onCloseWindow,
  onArchive,
  onDelete,
  onRetry,
  scheduled,
}: {
  confirming: Confirming;
  /** Its scheduled payments, which stop with it. */
  scheduled: number;
  category: LedgerCategory;
  /** Back to the category (the footer's "back"). */
  onBack: () => void;
  /** Leaves the whole window: ×, Escape and the backdrop (S8: the × always leaves). */
  onCloseWindow: () => void;
  onArchive: () => void;
  onDelete: () => void;
  onRetry: () => void;
}) => {
  const name = <strong className="keep-case">{category.name}</strong>;
  const status = confirming.kind === "delete" ? confirming.status : null;
  const archiveHelp =
    "Archiving hides it when adding entries. Past entries keep it, and you can restore it any time." +
    (scheduled ? " Its scheduled payments pause until it's restored and they're resumed." : "");

  return (
    <Modal isOpen onClose={onCloseWindow} className="CategoryManager CategoryManager--confirm">
      <Modal.Header title={`${confirming.kind} category`}>{confirming.kind} category</Modal.Header>
      <Modal.Body>
        {confirming.kind === "archive" && (
          <>
            <p>Archive {name}?</p>
            <p className="CategoryManager__hint">{archiveHelp}</p>
          </>
        )}
        {status === "checking" && (
          <p role="status">
            Checking whether any entries use {name}
            <LoadingDots label="" />
          </p>
        )}
        {status === "ready" && (
          <>
            <p>Delete {name}?</p>
            <p className="CategoryManager__hint">
              No entries use it, so it can be removed for good. This can't be undone.
              {scheduled > 0 && " Its scheduled payments stop too."}
            </p>
          </>
        )}
        {status === "in-use" && (
          <>
            <p>Some entries use {name}, so it can't be deleted.</p>
            <p className="CategoryManager__hint">
              {category.archived ? "It's already archived. " : "Archive it instead. "}
              {archiveHelp}
            </p>
          </>
        )}
        {status === "failed" && (
          <p className="error-message">Couldn't check whether this category is in use.</p>
        )}
      </Modal.Body>
      <Modal.Actions>
        <Button text="back" variant="secondary" onClick={onBack} />
        {confirming.kind === "archive" && <Button text="archive" onClick={onArchive} />}
        {(status === "checking" || status === "ready") && (
          <Button
            text="delete"
            variant="danger"
            loading={status === "checking"}
            disabled={status === "checking"}
            onClick={onDelete}
          />
        )}
        {status === "in-use" && !category.archived && (
          <Button text="archive instead" onClick={onArchive} />
        )}
        {status === "failed" && <Button text="try again" onClick={onRetry} />}
      </Modal.Actions>
    </Modal>
  );
};

export default CategoryManager;
