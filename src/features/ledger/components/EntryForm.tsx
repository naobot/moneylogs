import { FormEvent, useEffect, useRef, useState } from "react";
import cx from "classnames";

import { Currency } from "@/types/user";
import { LedgerCategory, LedgerEntryInput, NoteSuggestion } from "@/types/ledger";
import type { EntryFormValues } from "@/utils/ledgerEntries";
import {
  entryCategories,
  INCOME,
  INCOME_CATEGORY,
  MAX_NOTE_LENGTH,
  resolveCategory,
  validateEntry,
} from "@/utils/ledger";
import { entryBadgeKind, formatAmount, toEntryInput } from "@/utils/ledgerEntries";
import dayjs from "@/utils/configuredDayjs";
import { useDateFormat } from "@/utils/dateFormat";

import Amount from "@/components/Amount";
import Button from "@/components/Button";
import Field from "@/components/Field";
import PickerText from "@/components/PickerText";
import Select from "@/components/Select";
import Switch from "@/components/Switch";
import NoteInput from "./NoteInput";
import EntryBadge from "./EntryBadge";
import SplitSheet from "@/features/ledger/split/SplitSheet";
import PaidByLine from "@/features/ledger/split/PaidByLine";
import {
  cleanParts,
  defaultChoiceLabel,
  defaultParts,
  entryShares,
  paidByChoice,
  paidByEffect,
  type Participant,
  partsLabel,
  splitChipLabel,
} from "@/utils/split";
import type { SplitLog } from "../../../../functions/src/splitPlan";
import RepeatEntryModal from "./RepeatEntryModal";
import {
  describeRepeat,
  EntryRepeat,
  MAX_SCHEDULES_PER_CATEGORY,
  NO_REPEAT,
  repeatOnDate,
  ScheduleRepeat,
} from "@/utils/schedules";
import { isFixedCategory } from "@/utils/ledgerCategories";
import useMediaQuery from "@/hooks/useMediaQuery";
import { reportError } from "@/utils/reportError";
import { track } from "@/utils/analytics";
import { PHONE_QUERY, WIDE_MOUSE_QUERY } from "@/utils/mediaQueries";
import { useLedgerTour } from "@/features/ledger/tour/LedgerTour";
import type { LedgerTourTarget } from "@/features/ledger/tour/tourRules";

export type { EntryFormValues } from "@/utils/ledgerEntries";

/** What Add does besides logging the entry (set in the add form's repeat window). */
export type EntryExtras = {
  /** Set up a scheduled payment for the next ones. */
  repeat?: ScheduleRepeat;
  /** Make the entry's category a fixed cost first. */
  makeFixed?: boolean;
};

/** The add form's [↻]: "repeat this entry", and what that needs to know. */
export type EntryRepeatOptions = {
  /** Today in the user's zone ("YYYY-MM-DD"). */
  today: string;
  /** Scheduled payments a category has; undefined until they've loaded. */
  scheduleCount: (categoryId: string) => number | undefined;
  /** The repeat window opened: the schedules are read from then on. */
  onOpen: () => void;
};

type EntryFormProps = {
  mode: "add" | "edit";
  categories: ReadonlyArray<LedgerCategory>;
  initial: EntryFormValues;
  isSaving: boolean;
  onSubmit: (input: LedgerEntryInput, extras?: EntryExtras) => Promise<unknown>;
  onCancel?: () => void;
  /** Adds "edit categories…" to the category picker, which calls this instead of picking. */
  onEditCategories?: () => void;
  /** Your past notes in this log, offered under the note as you type (add mode only). */
  noteSuggestions?: Readonly<Record<string, NoteSuggestion>>;
  /** A past note was picked from that list. */
  onNoteSuggestionUsed?: () => void;
  /** Add mode: offers [↻] across from the date, to repeat the entry or make its category fixed. */
  repeatOptions?: EntryRepeatOptions;
  /** A log that splits costs: how this entry is split, and who paid. */
  splitting?: EntrySplitting;
  /** Edit mode: a scheduled payment logged this entry (its badge says so). */
  scheduled?: boolean;
};

/** What the form needs to split an entry (split costs). */
export type EntrySplitting = {
  /** The log's settings, members and people (splitLogOf). */
  log: SplitLog;
  /** Who can share, you first (splitParticipants). */
  participants: ReadonlyArray<Participant>;
  /** Your uid. */
  you: string;
  /** Anyone's name by participant id, people who were removed and members who left
   * included: "you" for you. */
  nameOf: (id: string) => string;
  /**
   * Adds a person without an account and gives back their id (the add and edit forms in
   * the log; not search or balances). Rejects with a message to show.
   */
  addPerson?: (name: string) => Promise<string>;
};

/** The picker's "edit categories…" option: never a category id. */
export const EDIT_CATEGORIES = "__edit_categories";

/** Tour steps that point into the add form, which has to be open for them. */
const FORM_TARGETS: ReadonlySet<LedgerTourTarget> = new Set([
  "amount",
  "currency",
  "category",
  "date",
  "note",
]);

/**
 * Compact, keyboard-first form for one entry. In "add" mode, a successful save clears the
 * amount and note but keeps currency/category/date, and refocuses the amount, so a run of
 * purchases can be logged quickly. The add form folds into a dashed "[+] add entry" bar
 * (dashed: you type here), closed on every visit like the social log's "new post".
 */
export const EntryForm = (props: EntryFormProps) => {
  // Every width folds the add form into its bar (PR #336 review: smaller while closed,
  // and the same step as the social log's "new post").
  const folds = props.mode === "add";
  // Not remembered: a log always opens on its entries, the form a tap away.
  const [open, setOpen] = useState(false);
  const toggle = () => setOpen((o) => !o);
  const { activeTarget } = useLedgerTour();
  const { formatDate } = useDateFormat();
  // The tour walks through the form's fields, so it opens the form while it does.
  const touring = !!activeTarget && FORM_TARGETS.has(activeTarget);

  if (folds && !open && !touring) {
    return (
      <button type="button" className="EntryForm__bar" aria-expanded={false} onClick={toggle}>
        <strong className="EntryForm__barTitle">
          <span aria-hidden="true">[+]</span> add entry
        </strong>
        <span className="EntryForm__barNote">
          <span className="EntryForm__barDate">
            {formatDate(dayjs(props.initial.date), { year: false })}
          </span>{" "}
          · {props.initial.currency}
        </span>
      </button>
    );
  }
  return (
    <EntryFormFields
      {...props}
      onFold={folds && !touring ? toggle : undefined}
      // Opened by a tap on the bar (not by the tour): go straight to the amount.
      focusAmount={open || props.mode === "edit"}
    />
  );
};

const EntryFormFields = ({
  mode,
  categories,
  initial,
  isSaving,
  onSubmit,
  onCancel,
  onEditCategories,
  noteSuggestions,
  onNoteSuggestionUsed,
  repeatOptions,
  splitting,
  scheduled,
  onFold,
  focusAmount,
}: EntryFormProps & {
  /** Folds the add form back into its bar (phones). */
  onFold?: () => void;
  /** Focus the amount on mount: an edit, or the add form just opened from its bar. */
  focusAmount: boolean;
}) => {
  const [values, setValues] = useState<EntryFormValues>(initial);
  const [failed, setFailed] = useState(false);
  const [repeat, setRepeat] = useState<EntryRepeat>(NO_REPEAT);
  const [repeatOpen, setRepeatOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const wideMouse = useMediaQuery(WIDE_MOUSE_QUERY);
  // Phones: the badge beside the date is just its icon, as in the list.
  const phone = useMediaQuery(PHONE_QUERY);
  const tour = useLedgerTour();
  // The first-run tour only walks through the add form.
  const tip = (target: LedgerTourTarget, pointAt?: string) =>
    mode === "add" ? tour.tip(target, pointAt) : null;

  const amountInput = () => formRef.current?.querySelector<HTMLInputElement>(".Amount__input");

  // A different default date (e.g. after switching month) resets the add form's date.
  useEffect(() => {
    if (mode === "add") setValues((v) => ({ ...v, date: initial.date }));
  }, [initial.date, mode]);

  // So does a change to the log's default currency (it updates live).
  useEffect(() => {
    if (mode === "add") setValues((v) => ({ ...v, currency: initial.currency }));
  }, [initial.currency, mode]);

  // If the selected category is archived or deleted while adding, fall back to the first
  // active one (the ledger's categories update live).
  useEffect(() => {
    if (mode !== "add") return;
    const active = entryCategories(categories);
    if (values.kind === "credit" && values.categoryId === INCOME_CATEGORY) return;
    if (active.length > 0 && !active.some((c) => c.id === values.categoryId)) {
      setValues((v) => ({ ...v, categoryId: active[0].id }));
    }
  }, [categories, mode, values.categoryId, values.kind]);

  // Only on mount: later renders mustn't pull focus back.
  const focusOnMount = useRef(focusAmount);
  useEffect(() => {
    if (focusOnMount.current) amountInput()?.focus();
  }, []);

  const set = (patch: Partial<EntryFormValues>) => {
    setFailed(false);
    setValues((v) => {
      const next = { ...v, ...patch };
      // A split the server stamped from the old category or payer follows the new one: drop
      // it and the server stamps the new default.
      const moved =
        (patch.categoryId !== undefined && patch.categoryId !== v.categoryId) ||
        ("paidBy" in patch && patch.paidBy !== v.paidBy);
      // Only while splitting is on and the entry counts: while it's paused the server would
      // stamp it as the payer's alone, wiping the shares it was logged with (PR #420 review).
      const on = splitting?.log.split?.on === true;
      const counts = on && !(splitting.log.split?.since && next.date < splitting.log.split.since);
      if (moved && counts && next.split?.mode === "default") next.split = null;
      // "Just mine" stays whoever paid: someone else paying for what's all yours means you
      // owe them all of it (split costs, Dec 2026).
      return next;
    });
  };
  const [splitOpen, setSplitOpen] = useState(false);
  // The split sheet opened from "paid by · someone new…": straight to who paid.
  const [splitAddingPayer, setSplitAddingPayer] = useState(false);
  // People added from the split sheet, named before the log's snapshot brings them.
  const [justAdded, setJustAdded] = useState<ReadonlyArray<Participant>>([]);
  const addPerson = async (name: string) => {
    const id = await splitting!.addPerson!(name);
    setJustAdded((added) => [...added, { id, name, kind: "person", you: false }]);
    return id;
  };
  const { formatDate } = useDateFormat();

  // Back to spending from income: income isn't a spending category, so take the first one.
  const firstCategory = () => entryCategories(categories)[0]?.id ?? "";
  const setKind = (kind: EntryFormValues["kind"]) => {
    // Scheduled payments are spending: money in drops the repeat, and who paid.
    if (kind === "credit") setRepeat(NO_REPEAT);
    if (kind === "credit" && values.paidBy) set({ paidBy: undefined });
    set(
      kind === "spend" && values.categoryId === INCOME_CATEGORY
        ? { kind, categoryId: firstCategory() }
        : { kind },
    );
  };

  // Split costs count from the log's start day: an entry dated before it is nobody
  // else's, so it's saved without a split or another payer (PR #420 review). While
  // splitting is paused an entry keeps what it has.
  const splitSince = splitting?.log.split?.on === true ? splitting.log.split.since : undefined;
  const beforeSplitting =
    !!splitSince && /^\d{4}-\d{2}-\d{2}$/.test(values.date) && values.date < splitSince;
  // An entry that was already before the start when it was opened keeps who paid and its
  // split: editing its note mustn't make a cost Mum paid yours (PR #420 review). Only a new
  // entry dated there, or one moved there, loses them.
  const wasBeforeSplitting = mode === "edit" && !!splitSince && initial.date < splitSince;
  const dropSplit = beforeSplitting && !wasBeforeSplitting;
  const input = toEntryInput(dropSplit ? { ...values, split: null, paidBy: undefined } : values);
  const errors = validateEntry(input, categories);
  // Amounts typed in the split sheet must still add up once the total changes: stored,
  // they'd be read as weights and scaled (PR #420 review).
  const splitSum =
    input.split?.mode === "exact"
      ? Object.values(input.split.parts).reduce((t, n) => t + (Number(n) || 0), 0)
      : undefined;
  const splitMismatch =
    splitSum !== undefined &&
    Number.isFinite(input.amount) &&
    Math.round(splitSum * 100) !== Math.round(input.amount * 100);
  const amountTouched = values.amount.trim() !== "";

  // Money in can be income, or a refund against one of the categories.
  const credit = values.kind === "credit";
  const category = categories.find((c) => c.id === values.categoryId);
  // In the open add form (not while the tour walks it), for spending.
  // A one-off is an exception, a repeat the opposite: one or the other.
  const canRepeat = !!repeatOptions && !!onFold && !credit && !!category && !values.oneOff;
  // A repeat falls on the entry's date until a day is picked for it.
  const repeats =
    repeat.repeat && !repeat.dayPicked && /^\d{4}-\d{2}-\d{2}$/.test(values.date)
      ? repeatOnDate(repeat.repeat.every, values.date)
      : repeat.repeat;
  const repeatSet = canRepeat && (!!repeats || repeat.makeFixed);
  // "Don't count in my budget": spending and refunds, never income (in no budget anyway).
  const canOneOff = values.categoryId !== INCOME_CATEGORY && !repeatSet;
  const oneOffSet = canOneOff && values.oneOff === true;
  const badge = repeatSet
    ? null
    : entryBadgeKind({
        oneOff: oneOffSet,
        scheduled: scheduled && !credit,
        fixed: !credit && !!category && isFixedCategory(category),
      });
  // The sheet checked the cap for the category it was opened on: the entry may have moved
  // to a full one since. Add waits until it's another category or the repeat is dropped.
  const scheduleCount = repeatSet && repeats ? repeatOptions.scheduleCount(category.id) : undefined;
  const repeatFull = scheduleCount !== undefined && scheduleCount >= MAX_SCHEDULES_PER_CATEGORY;
  // A schedule logs each copy as paid by you, split the log's way: it doesn't carry who
  // paid or a split picked by hand (#421). Add waits until one of them is dropped; making
  // the category fixed alone is fine.
  const repeatNotOwn =
    repeatSet && !!repeats && (!!input.paidBy || (!!input.split && input.split.mode !== "default"));
  // Adds clear instantly, so let the next one go while the previous write is in flight;
  // edits wait for their save.
  const canSave =
    errors.length === 0 &&
    !repeatFull &&
    !repeatNotOwn &&
    !splitMismatch &&
    (mode === "add" || !isSaving);
  const options = [...(credit ? [INCOME] : []), ...entryCategories(categories)];
  const notePlaceholder = credit
    ? "Example: pay, refund, cashback"
    : "Example: coffee, new shoes, etc.";
  // Editing an entry in an archived category keeps it selectable for that entry.
  if (values.categoryId && !options.some((c) => c.id === values.categoryId)) {
    options.push(resolveCategory(values.categoryId, categories));
  }
  const categoryOptions = [
    ...options.map((c) => ({
      value: c.id,
      label: `${c.name}${c.archived ? " (archived)" : ""}`,
    })),
    ...(onEditCategories
      ? [
          { value: "__separator", label: "──────", disabled: true },
          { value: EDIT_CATEGORIES, label: "edit categories…" },
        ]
      : []),
  ];

  // Split costs, while the log splits them: not for income, which is never split. Who
  // paid and how it's split sit behind [÷], so an entry that isn't split looks as it
  // always did (split costs review). A log with nobody else in it yet still offers [÷]
  // when someone can be added there: that's how a first person (a loan) gets in without
  // a trip to Manage. A full list is refused by the add itself, with the reason.
  const canAddPerson = !!splitting?.addPerson;
  const participants: ReadonlyArray<Participant> = splitting
    ? [
        ...splitting.participants,
        ...justAdded.filter((a) => !splitting.participants.some((p) => p.id === a.id)),
      ]
    : [];
  const showSplit =
    !!splitting &&
    splitting.log.split?.on === true &&
    (participants.length > 1 || canAddPerson) &&
    !beforeSplitting &&
    values.categoryId !== INCOME_CATEGORY;
  const people = participants.filter((p) => p.kind === "person");
  // Someone since removed from the log can still be an entry's payer: keep them pickable
  // (and named) while it's being edited, or the select reads blank (PR #420 review).
  const payerOf = (id: string | undefined): Participant | undefined =>
    id && splitting
      ? (people.find((p) => p.id === id) ?? {
          id,
          name: splitting.nameOf(id),
          kind: "person",
          you: false,
        })
      : undefined;
  const payer = payerOf(values.paidBy);
  const payerOptions = payer && !people.includes(payer) ? [...people, payer] : people;
  const defaultFor = (paidBy: string | undefined) => {
    const parts = splitting
      ? defaultParts(splitting.log, {
          authorUid: splitting.you,
          categoryId: values.categoryId,
          ...(paidBy ? { paidBy } : {}),
        })
      : {};
    const ownSplit = splitting?.log.split?.byCategory?.[values.categoryId];
    const logLabel = splitting ? partsLabel(splitting.log.split?.weights, participants) : "";
    const paidName = payerOf(paidBy)?.name;
    const note = !splitting
      ? ""
      : ownSplit
        ? `${category?.name ?? "This category"} has its own split: ${partsLabel(ownSplit, participants)}.`
        : // A solo log's "just you" gives way when someone else paid: half theirs (defaultParts).
          paidBy && logLabel === "just you"
          ? `${paidName ?? "They"} paid, so it's split half and half with you.`
          : `${category?.name ?? "This category"} uses the log's split: ${logLabel}.`;
    return { parts, note };
  };
  // Who paid, on a line of its own once there's someone else who could have (split costs,
  // Dec 2026): money in is never paid by someone else.
  const showPaidBy = showSplit && !credit && payerOptions.length > 0;
  // Who paid or a split picked by hand: said in a chip beside the date, like a repeat,
  // unless the paid-by line already says it. A default split (a stamped one included) is
  // how every entry in the log goes.
  const custom = !!values.split && values.split.mode !== "default";
  const splitSet = showSplit && (!!payer || custom);
  const splitChip = splitSet && (payer ? !showPaidBy : true);
  const splitParts = values.split?.parts ?? defaultFor(values.paidBy).parts;
  // Someone else paid: what you owe them, the point of naming them.
  const yourShare =
    payer && input.amount > 0
      ? (entryShares(input.amount, cleanParts(splitParts), input.currency)[splitting!.you] ?? 0)
      : 0;
  const paidByLine = showPaidBy && (
    <div className="EntryForm__cell EntryForm__cell--paid">
      <PaidByLine
        paidBy={values.paidBy}
        payers={payerOptions}
        onPaidBy={(paidBy) => set({ paidBy })}
        onSomeoneNew={
          canAddPerson
            ? () => {
                setSplitAddingPayer(true);
                setSplitOpen(true);
              }
            : undefined
        }
        choice={paidByChoice(values.split)}
        defaultLabel={defaultChoiceLabel(defaultFor(values.paidBy).parts, participants)}
        customLabel={
          custom
            ? splitChipLabel(values.split, splitParts, input.amount, values.currency, participants)
            : undefined
        }
        onChoice={(choice) => {
          if (choice === "custom") setSplitOpen(true);
          else if (choice === "mine")
            set({ split: { parts: { [splitting!.you]: 1 }, mode: "mine" } });
          else set({ split: null });
        }}
        effect={
          payer
            ? paidByEffect(
                payer.name ?? "they",
                yourShare,
                input.amount,
                values.currency,
                category?.name,
              )
            : undefined
        }
      />
    </div>
  );
  const splitWords = !splitSet
    ? ""
    : payer
      ? `${payer.name ?? "someone"} paid${yourShare > 0 ? ` · you owe ${formatAmount(yourShare, values.currency)}` : ""}`
      : splitChipLabel(values.split, splitParts, input.amount, values.currency, participants);
  const dateCell = (
    <div className="EntryForm__cell EntryForm__cell--date">
      {tip("date")}
      <PickerText
        type="date"
        aria-label="date"
        value={values.date}
        onChange={(date) => set({ date })}
      />
      {badge && (
        // A one-off, scheduled or fixed: a small badge right after the date (on phones
        // just its icon). A set repeat has its own chip instead.
        <EntryBadge kind={badge} iconOnly={phone} />
      )}
    </div>
  );
  const oneOffButton = canOneOff && (
    <button
      type="button"
      className="EntryForm__fold EntryForm__oneOff"
      aria-label="One-off: don't count it in my budget"
      title="One-off: don't count it in my budget"
      aria-pressed={oneOffSet}
      onClick={() => set({ oneOff: !oneOffSet })}
    >
      [1×]
    </button>
  );
  const splitButton = showSplit && (
    <button
      type="button"
      className="EntryForm__fold EntryForm__splitButton"
      aria-label="Split this entry, or say who paid"
      title="Split this entry, or say who paid"
      aria-haspopup="dialog"
      aria-pressed={splitSet}
      onClick={() => setSplitOpen(true)}
    >
      [÷]
    </button>
  );

  // A past note brings the category it was last logged under, if that's still one to pick;
  // the amount is always yours to type.
  const pickNote = (s: NoteSuggestion) => {
    const stillPickable =
      s.categoryId === INCOME_CATEGORY
        ? credit
        : entryCategories(categories).some((c) => c.id === s.categoryId);
    set(stillPickable ? { note: s.note, categoryId: s.categoryId } : { note: s.note });
    onNoteSuggestionUsed?.();
    if (!amountTouched) amountInput()?.focus();
  };

  const handleSubmit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!canSave) return;
    // In add mode, clear right away rather than after the server acknowledges the write
    // (the new row already shows from Firestore's local snapshot), and restore on failure.
    const submitted = values;
    const submittedRepeat = repeat;
    const extras: EntryExtras | undefined = repeatSet
      ? {
          ...(repeats ? { repeat: repeats } : {}),
          ...(repeat.makeFixed ? { makeFixed: true } : {}),
        }
      : undefined;
    if (mode === "add") {
      // A repeat is for this entry only, not the rest of a run.
      setRepeat(NO_REPEAT);
      // Money in is the exception, so the next entry is spending again.
      setValues((v) => ({
        ...v,
        amount: "",
        note: "",
        // How one entry was split, or who paid, is for that entry alone, as is a one-off.
        split: null,
        paidBy: undefined,
        oneOff: false,
        kind: "spend",
        categoryId: v.categoryId === INCOME_CATEGORY ? firstCategory() : v.categoryId,
      }));
      amountInput()?.focus();
    }
    try {
      await (extras ? onSubmit(input, extras) : onSubmit(input));
      // Counted once an entry becomes a one-off, not on every toggle.
      if (input.oneOff && !(mode === "edit" && initial.oneOff)) {
        track("entry_one_off", { mode });
      }
    } catch (err) {
      reportError(err, {
        feature: "ledger_entry",
        action: mode === "add" ? "add_entry" : "edit_entry",
      });
      if (mode === "add") {
        setValues(submitted);
        setRepeat(submittedRepeat);
      }
      setFailed(true);
    }
  };

  return (
    <form
      ref={formRef}
      className={cx("EntryForm", `EntryForm--${mode}`, { "EntryForm--unfolded": onFold })}
      onSubmit={handleSubmit}
      onKeyDown={(e) => {
        // Escape in the split sheet closes the sheet, not the edit (PR #420 review).
        if (e.key === "Escape" && onCancel && !isSaving && !splitOpen) onCancel();
      }}
      noValidate
    >
      <div
        className={cx("EntryForm__fields", {
          "EntryForm__fields--repeat": repeatSet || splitChip,
          "EntryForm__fields--paid": !!paidByLine,
        })}
      >
        {/* The date as text: a tap opens the OS calendar (PR #336 review). */}
        {onFold ? (
          // The add form: [-] at the top left, where the bar's [+] was, apart from the
          // tools across that change what the entry is.
          <div className="EntryForm__head">
            <button
              type="button"
              className="EntryForm__fold EntryForm__foldClose"
              aria-label="Close entry form"
              aria-expanded
              onClick={onFold}
            >
              [-]
            </button>
            {dateCell}
          </div>
        ) : (
          dateCell
        )}
        {onFold && (
          <div className="EntryForm__tools">
            {oneOffButton}
            {splitButton}
            {canRepeat && (
              <button
                type="button"
                className="EntryForm__fold EntryForm__repeat"
                aria-label="Repeat this entry"
                title="Repeat this entry"
                aria-haspopup="dialog"
                aria-pressed={repeatSet}
                onClick={() => {
                  repeatOptions.onOpen();
                  setRepeatOpen(true);
                }}
              >
                [↻]
              </button>
            )}
          </div>
        )}
        {(repeatSet || splitChip) && (
          <div className="EntryForm__chips">
            {repeatSet && (
              // What Add will do besides logging it, in a dotted (waiting) frame.
              <div className="EntryForm__repeatChip">
                <button
                  type="button"
                  className="EntryForm__repeatChipText"
                  aria-haspopup="dialog"
                  onClick={() => {
                    repeatOptions.onOpen();
                    setRepeatOpen(true);
                  }}
                >
                  {repeats ? `↻ ${describeRepeat(repeats)}` : "→ fixed cost"}
                </button>
                <button
                  type="button"
                  className="EntryForm__repeatChipClear"
                  aria-label={repeats ? "Don't repeat" : "Don't make it a fixed cost"}
                  onClick={() => setRepeat(NO_REPEAT)}
                >
                  ×
                </button>
              </div>
            )}
            {splitSet && (
              // Who paid, or the split picked for this entry.
              <div className="EntryForm__repeatChip EntryForm__splitChip">
                <button
                  type="button"
                  className="EntryForm__repeatChipText keep-case"
                  aria-haspopup="dialog"
                  onClick={() => setSplitOpen(true)}
                >
                  {splitWords}
                </button>
                <button
                  type="button"
                  className="EntryForm__repeatChipClear"
                  aria-label="Back to the log's split, paid by you"
                  onClick={() => set({ paidBy: undefined, split: null })}
                >
                  ×
                </button>
              </div>
            )}
          </div>
        )}
        {paidByLine}
        <div className="EntryForm__cell EntryForm__cell--category">
          {tip("category")}
          <Select
            label="category"
            value={values.categoryId}
            options={categoryOptions}
            onChange={(categoryId) => {
              // Opens the categories window; the picked category stays as it was.
              if (categoryId === EDIT_CATEGORIES) onEditCategories?.();
              else set({ categoryId });
            }}
          />
        </div>
        <div className="EntryForm__cell EntryForm__cell--amount">
          {tip("amount", ".Amount__input")}
          {tip("currency", ".Amount__currency")}
          <Amount
            label="amount"
            value={values.amount}
            currency={values.currency}
            onChange={(amount) => set({ amount })}
            onCurrencyChange={(currency: Currency) => set({ currency })}
            placeholder="0"
            aria-invalid={amountTouched && errors.includes("amount") ? true : undefined}
          />
        </div>
        <div className="EntryForm__cell EntryForm__cell--note">
          {tip("note")}
          {mode === "add" && noteSuggestions ? (
            <NoteInput
              label="note"
              maxLength={MAX_NOTE_LENGTH}
              placeholder={notePlaceholder}
              value={values.note}
              onChange={(note) => set({ note })}
              onPick={pickNote}
              suggestions={noteSuggestions}
              credit={credit}
              categories={categories}
            />
          ) : (
            <Field
              label="note"
              maxLength={MAX_NOTE_LENGTH}
              placeholder={notePlaceholder}
              value={values.note}
              onChange={(e) => set({ note: e.target.value })}
            />
          )}
        </div>
        <div className="EntryForm__actions">
          {/* Money in is the exception: a small spent | received switch beside the
              action it changes, so the form keeps its rows and spending stays the
              default (PR #342 review). */}
          <Switch
            className="EntryForm__credit"
            label="money in"
            states={{ off: "spent", on: "received" }}
            checked={credit}
            onChange={(on) => setKind(on ? "credit" : "spend")}
          />
          {/* Editing has no [-] [↻] row: [1×] and [÷] sit with the action. */}
          {!onFold && oneOffButton}
          {!onFold && splitButton}
          <Button
            text={mode === "add" ? "Add" : "Save"}
            variant="primary"
            className="EntryForm__save"
            disabled={!canSave}
            loading={mode === "edit" && isSaving}
            onClick={() => void handleSubmit()}
          />
          {onCancel && (
            // The way out, at the right like a modal's ×. With a mouse a bare ×
            // (PR #330 review); phones keep the word to tap.
            <Button
              variant="secondary"
              text={wideMouse ? "×" : "Close"}
              title="Close"
              aria-label="Close"
              className="EntryForm__close"
              disabled={isSaving}
              onClick={onCancel}
            />
          )}
        </div>
      </div>
      {/* Enter in any field submits via the form's implicit submission. */}
      <button type="submit" className="EntryForm__submit" tabIndex={-1} aria-hidden="true" />
      {canRepeat && (
        <RepeatEntryModal
          isOpen={repeatOpen}
          onClose={() => setRepeatOpen(false)}
          value={{ ...repeat, repeat: repeats }}
          onDone={setRepeat}
          date={values.date}
          today={repeatOptions.today}
          categoryName={category.name}
          fixed={isFixedCategory(category)}
          scheduleCount={repeatOptions.scheduleCount(category.id)}
        />
      )}
      {showSplit && (
        <SplitSheet
          isOpen={splitOpen}
          onClose={() => {
            setSplitOpen(false);
            setSplitAddingPayer(false);
          }}
          split={values.split ?? null}
          paidBy={values.paidBy}
          payers={credit ? undefined : payerOptions}
          defaultFor={defaultFor}
          participants={participants}
          you={splitting.you}
          amount={input.amount}
          currency={values.currency}
          onAddPerson={canAddPerson ? addPerson : undefined}
          onDone={(split, paidBy) => set({ split, paidBy })}
          addingPayer={splitAddingPayer}
          categoryName={category?.name}
        />
      )}
      {repeatFull && (
        <p className="EntryForm__error">
          <span className="keep-case">{category?.name}</span> already has{" "}
          {MAX_SCHEDULES_PER_CATEGORY} scheduled payments. Pick another category, or drop the repeat
          with its ×.
        </p>
      )}
      {repeatNotOwn && (
        <p className="EntryForm__error">
          A repeat logs every copy as paid by you, split the log&apos;s way. Drop the repeat or who
          paid with its ×.
        </p>
      )}
      {splitMismatch && (
        <p className="EntryForm__error">
          The split&apos;s amounts add up to {formatAmount(splitSum, values.currency)}, not{" "}
          {formatAmount(input.amount, values.currency)}.{" "}
          {showSplit ? "Open the split to fix them." : "Change them from the log's entries."}
        </p>
      )}
      {dropSplit &&
        !credit &&
        (splitting?.participants.length ?? 0) > 1 &&
        values.categoryId !== INCOME_CATEGORY && (
          <p className="EntryForm__note">
            Splitting starts {formatDate(dayjs(splitSince), { year: false })}: this one isn&apos;t
            split, and it&apos;s yours alone.
          </p>
        )}
      {failed && <p className="EntryForm__error">Couldn't save that entry. Please try again.</p>}
    </form>
  );
};

export default EntryForm;
