import { isTracked } from "@/utils/trackedLogs";
import { useMemo, useState } from "react";
import { useCurrentUser } from "@/contexts";
import { LoadingDots } from "@/components/LoadingDots";
import { Link } from "react-router-dom";
import { useGetLedgerEntries } from "@/hooks/useGetLedgerEntries";
import { useLedgerRollups } from "@/hooks/useLedgerRollups";
import { useLedgerEntryQuery } from "@/hooks/useLedgerEntryQuery";
import { Ledger as LedgerType, LedgerEntryInput } from "@/types/ledger";
import {
  entryCategories,
  formatMonth,
  INCOME_CATEGORY,
  monthKeyOf,
  todayInTz,
} from "@/utils/ledger";
import { defaultEntryDate } from "@/utils/ledgerEntries";
import EntryForm, { EntryExtras } from "./EntryForm";
import { useLedgerScheduleQuery } from "@/hooks/useLedgerScheduleQuery";
import { useLedgerSchedules } from "@/hooks/useLedgerSchedules";
import { useLedgerCategoryQuery } from "@/hooks/useLedgerCategoryQuery";
import { useToastContext } from "@/hooks/useToastContext";
import { isFixedCategory } from "@/utils/ledgerCategories";
import { reportError } from "@/utils/reportError";
import {
  describeRepeat,
  formatDueDay,
  scheduleLabelOf,
  schedulesByCategory,
} from "@/utils/schedules";
import { useNoteSuggestions } from "@/hooks/useNoteSuggestions";
import EntryList from "./EntryList";
import LedgerSettleSheet from "@/features/ledger/split/LedgerSettleSheet";
import type { SettleStart } from "@/features/ledger/split/SettleSheet";
import { blocksNoSpend } from "../../../../functions/src/noSpendPlan";
import { fixedIdsOf } from "@/utils/fixedCosts";
import { useEntrySplitting } from "@/features/ledger/split/useEntrySplitting";
import { PersonChangeError, useLedgerSplitQuery } from "@/hooks/useLedgerSplitQuery";
import { useShowPayments } from "@/features/ledger/split/useShowPayments";
import { PERSON_ERROR_TEXT, splitOn } from "@/utils/split";
import LedgerShell, { LedgerShellContext } from "./LedgerShell";
import LedgerSummary from "./LedgerSummary";
import { sublogPaths } from "@/utils/sublogs";
import { useSublogLinks } from "@/features/ledger/sublogs/useSublogLinks";
import { NoSpendDay } from "@/features/ledger/noSpend/NoSpendDay";
import { useNoSpendMonth } from "@/features/ledger/noSpend/useNoSpendMonth";
import SublogCrumb from "@/features/ledger/sublogs/SublogCrumb";
import { useLedgerTour } from "@/features/ledger/tour/LedgerTour";
import { track } from "@/utils/analytics";

type LedgerProps = {
  ledger: LedgerType;
};

/** The entries view of a financial log (/l/:ledgerId). */
export const Ledger = ({ ledger }: LedgerProps) => (
  <LedgerShell ledger={ledger} view="entries">
    {(ctx) => <LedgerEntries ledger={ledger} {...ctx} />}
  </LedgerShell>
);

const LedgerEntries = ({
  ledger,
  month,
  today,
  setMonth,
  periodNav,
  buddy,
  aside,
  openBudgets,
  openCategories,
}: LedgerProps & LedgerShellContext) => {
  const { user } = useCurrentUser();
  const entriesQuery = useGetLedgerEntries({ ledgerId: ledger.id, month });
  const rollupsQuery = useLedgerRollups({ ledger, month });
  const { entries } = entriesQuery;
  const { rollups } = rollupsQuery;
  const isLoading = entriesQuery.isLoading || rollupsQuery.isLoading;
  const isError = entriesQuery.isError || rollupsQuery.isError;
  const { addEntry, editEntry, moveEntry, deleteEntry } = useLedgerEntryQuery();
  const tour = useLedgerTour();
  const noteSuggestions = useNoteSuggestions(ledger.id, user?.userId);
  const { repeatEntry } = useLedgerScheduleQuery();
  const { saveCategoryOps } = useLedgerCategoryQuery();
  const { showToast } = useToastContext();
  // Read once the add form's repeat window has opened (for its per-category cap).
  const [readSchedules, setReadSchedules] = useState(false);
  const { schedules } = useLedgerSchedules(readSchedules ? ledger.id : undefined);
  const scheduled = schedules ? schedulesByCategory(schedules) : undefined;

  const isShared = (ledger.memberUids?.length ?? 0) > 1;
  const logSplitting = useEntrySplitting(ledger);
  // The add and edit forms can add someone from their split sheet ([÷]).
  const { addPerson } = useLedgerSplitQuery();
  const addPersonMutate = addPerson.mutate;
  const userUid = user?.userId;
  const splitting = useMemo(
    () =>
      logSplitting && userUid
        ? {
            ...logSplitting,
            addPerson: async (name: string) => {
              try {
                const id = await addPersonMutate({ ledgerId: ledger.id, uid: userUid, name });
                track("person_added", {
                  count: (ledger.people?.length ?? 0) + 1,
                  from: "entry_form",
                });
                return id;
              } catch (err) {
                if (err instanceof PersonChangeError)
                  throw new Error(PERSON_ERROR_TEXT[err.reason]);
                reportError(err, { feature: "split", action: "add_person", toast: false });
                throw new Error("Couldn't add them. Please try again.");
              }
            },
          }
        : logSplitting,
    // addPerson.mutate is a new function each render; the rest decides what it does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [logSplitting, userUid, ledger.id, ledger.people?.length],
  );
  // The switch lives in the title bar only while splitting is on, so a paused log always
  // shows its payments: otherwise there'd be no way to bring them back (PR #420 review).
  const [paymentsChoice] = useShowPayments(ledger.id);
  const paymentsShown = paymentsChoice || !splitOn(ledger);
  // One of your payments being edited, in the settle sheet.
  const [editingPayment, setEditingPayment] = useState<SettleStart | null>(null);
  const categories = ledger.categories ?? [];
  const fixedIds = fixedIdsOf(categories);
  const firstCategory = entryCategories(categories)[0]?.id ?? "";
  const sublogLinks = useSublogLinks(categories);
  const sublogs = sublogPaths(sublogLinks, month, monthKeyOf(today));
  const openableSublogs = categories.filter((c) => sublogs.get(c.id));

  // This month's no-spend checks, each under its day's header: those days get their place
  // in the list even with nothing logged. Not in a log this person untracked: no-spend
  // days are the buddy's, and it isn't watching here.
  const noSpend = useNoSpendMonth({
    ledgerId: ledger.id,
    today,
    firstDay: ledger.createdAt?.toDate
      ? todayInTz(user?.timezone, ledger.createdAt.toDate().valueOf())
      : undefined,
    loggedDays: new Set(
      entries.filter((e) => !!user && blocksNoSpend(e, user.userId, fixedIds)).map((e) => e.date),
    ),
    // Days with only entries that don't count (rent, a cost someone else paid): "nothing
    // else spent", since they're right there in the list.
    otherEntryDays: new Set(
      entries.filter((e) => !!user && e.authorUid === user.userId).map((e) => e.date),
    ),
    enabled: month === monthKeyOf(today) && !isLoading && isTracked(user, ledger.id),
  });
  const shown = noSpend.filter((o) => o.status !== "hidden");
  const dayNotes = shown.length
    ? {
        notes: new Map(shown.map((o) => [o.day, <NoSpendDay key={o.day} offer={o} />])),
        currency: ledger.defaultCurrency,
      }
    : undefined;

  /**
   * After an entry added with "repeat" (or "fixed cost") set: make its category fixed,
   * then schedule the next ones, starting after the entry's own day. The entry is saved
   * whatever happens here.
   */
  const setUpRepeat = async (input: LedgerEntryInput, extras: EntryExtras, entryId: string) => {
    if (!user) return;
    const category = categories.find((c) => c.id === input.categoryId);
    if (!category) return;
    try {
      // A repeat needs a fixed category, whichever one the entry ended up in.
      if ((extras.makeFixed || extras.repeat) && !isFixedCategory(category)) {
        await saveCategoryOps.mutate({
          ledgerId: ledger.id,
          ops: [{ type: "setFixed", id: category.id, fixed: true }],
          month: monthKeyOf(today),
        });
      }
      if (extras.repeat) {
        const result = await repeatEntry.mutate({
          ledgerId: ledger.id,
          input: {
            categoryId: category.id,
            label: scheduleLabelOf(input.note, category.name),
            amount: input.amount,
            currency: input.currency,
            repeat: extras.repeat,
          },
          owner: { uid: user.userId, userDocId: user.id },
          date: input.date,
          timezone: user.timezone,
          // Marked as the schedule's own, so it shows ↻ like the ones it logs next.
          entryId,
        });
        track("schedule_payment", { action: "create", repeat: extras.repeat.every });
        showToast(
          result === "set"
            ? `Repeats ${describeRepeat(extras.repeat)}. Find it under ${category.name} in Categories.`
            : `Entry added. Its repeat waits, paused, so ${formatDueDay(input.date)} isn't logged twice: resume it under ${category.name} in Categories after that day.`,
          "success",
        );
      }
    } catch (err) {
      reportError(err, { feature: "ledger", action: "repeat_entry" });
      showToast(
        extras.repeat
          ? "Entry added, but its repeat couldn't be set up. Try again from Categories."
          : "Entry added, but its category couldn't be made a fixed cost.",
        "error",
      );
    }
  };

  const handleAdd = async (input: LedgerEntryInput, extras?: EntryExtras) => {
    if (!user) throw new Error("Not signed in");
    const entryId = await addEntry.mutate({
      ledgerId: ledger.id,
      input,
      author: { uid: user.userId, userDocId: user.id, displayName: user.displayName },
    });
    track("add_entry", {
      shared_log: isShared,
      has_note: !!input.note?.trim(),
      kind:
        input.kind !== "credit"
          ? "spend"
          : input.categoryId === INCOME_CATEGORY
            ? "income"
            : "refund",
      repeats: !!extras?.repeat,
    });
    if (input.split || input.paidBy) {
      track("split_custom_entry", {
        mode: input.split?.mode ?? "default",
        paid_by_person: !!input.paidBy,
      });
    }
    if (extras?.repeat || extras?.makeFixed) void setUpRepeat(input, extras, entryId);
    // A first entry means they've got the hang of it.
    if (tour.activeTarget) tour.complete();
    // Logged into another month (e.g. a late receipt): jump there so it's visible.
    if (monthKeyOf(input.date) !== month) setMonth(monthKeyOf(input.date));
  };

  return (
    <>
      <LedgerSummary
        ledger={ledger}
        month={month}
        today={today}
        entries={entries}
        rollups={rollups}
        isLoading={isLoading}
        periodNav={periodNav}
        buddy={buddy}
        aside={aside}
        onEditBudget={openBudgets}
      />

      <EntryForm
        mode="add"
        categories={categories}
        isSaving={addEntry.isLoading}
        initial={{
          kind: "spend",
          amount: "",
          currency: ledger.defaultCurrency,
          categoryId: firstCategory,
          date: defaultEntryDate(month, today),
          note: "",
        }}
        onSubmit={handleAdd}
        splitting={splitting}
        onEditCategories={openCategories}
        noteSuggestions={noteSuggestions}
        onNoteSuggestionUsed={() => track("note_suggestion_used", { shared_log: isShared })}
        repeatOptions={{
          today,
          scheduleCount: (id) => (scheduled ? (scheduled.get(id)?.length ?? 0) : undefined),
          onOpen: () => setReadSchedules(true),
        }}
      />

      {openableSublogs.length > 0 && (
        <div className="Ledger__dayBar">
          <p className="SublogHint">
            For{" "}
            {openableSublogs.map((c, i) => (
              <span key={c.id}>
                {i > 0 && (i === openableSublogs.length - 1 ? " or " : ", ")}
                <Link to={sublogs.get(c.id)!}>{c.name} ›</Link>
              </span>
            ))}
            , add it in that log.
          </p>
        </div>
      )}

      {isLoading && (
        <p className="Ledger__empty">
          <LoadingDots />
        </p>
      )}
      {isError && <p className="error-message">Couldn't load entries for {formatMonth(month)}.</p>}
      {!isLoading && !isError && entries.length === 0 && rollups.length === 0 && !dayNotes && (
        <p className="Ledger__empty">No entries in {formatMonth(month)} yet.</p>
      )}
      {!isLoading && (entries.length > 0 || rollups.length > 0 || dayNotes) && (
        <EntryList
          entries={entries}
          categories={categories}
          rollups={rollups}
          sublogs={sublogs}
          currentUid={user?.userId}
          today={today}
          dayNotes={dayNotes}
          showAuthors={isShared}
          isSavingEdit={editEntry.isLoading}
          isDeleting={deleteEntry.isLoading}
          onEdit={(entryId, input) => editEntry.mutate({ ledgerId: ledger.id, entryId, input })}
          onDelete={(entryId) => deleteEntry.mutate({ ledgerId: ledger.id, entryId })}
          splitting={splitting}
          showPayments={paymentsShown}
          onEditPayment={(entry) => setEditingPayment({ kind: "edit", entry })}
          onMove={(positions) => {
            track("reorder_entry", { shared_log: isShared });
            return moveEntry.mutate({ ledgerId: ledger.id, positions });
          }}
        />
      )}

      {/* In a sublog, where its spending counts: a footer that stays at the bottom. */}
      {ledger.parentLink && (
        <div className="Ledger__crumb">
          <SublogCrumb ledger={ledger} />
        </div>
      )}
      {editingPayment && (
        <LedgerSettleSheet
          ledger={ledger}
          start={editingPayment}
          today={today}
          onClose={() => setEditingPayment(null)}
        />
      )}
    </>
  );
};

export default Ledger;
