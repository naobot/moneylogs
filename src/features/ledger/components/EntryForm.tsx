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
import { toEntryInput } from "@/utils/ledgerEntries";
import dayjs from "@/utils/configuredDayjs";
import { useDateFormat } from "@/utils/dateFormat";

import Amount from "@/components/Amount";
import Button from "@/components/Button";
import Field from "@/components/Field";
import PickerText from "@/components/PickerText";
import Select from "@/components/Select";
import Switch from "@/components/Switch";
import NoteInput from "./NoteInput";
import useMediaQuery from "@/hooks/useMediaQuery";
import { reportError } from "@/utils/reportError";
import { WIDE_MOUSE_QUERY } from "@/utils/mediaQueries";
import { useLedgerTour } from "@/features/ledger/tour/LedgerTour";
import type { LedgerTourTarget } from "@/features/ledger/tour/tourRules";

export type { EntryFormValues } from "@/utils/ledgerEntries";

type EntryFormProps = {
  mode: "add" | "edit";
  categories: ReadonlyArray<LedgerCategory>;
  initial: EntryFormValues;
  isSaving: boolean;
  onSubmit: (input: LedgerEntryInput) => Promise<unknown>;
  onCancel?: () => void;
  /** Adds "edit categories…" to the category picker, which calls this instead of picking. */
  onEditCategories?: () => void;
  /** Your past notes in this log, offered under the note as you type (add mode only). */
  noteSuggestions?: Readonly<Record<string, NoteSuggestion>>;
  /** A past note was picked from that list. */
  onNoteSuggestionUsed?: () => void;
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
  const formRef = useRef<HTMLFormElement>(null);
  const wideMouse = useMediaQuery(WIDE_MOUSE_QUERY);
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
    setValues((v) => ({ ...v, ...patch }));
  };

  // Back to spending from income: income isn't a spending category, so take the first one.
  const firstCategory = () => entryCategories(categories)[0]?.id ?? "";
  const setKind = (kind: EntryFormValues["kind"]) =>
    set(
      kind === "spend" && values.categoryId === INCOME_CATEGORY
        ? { kind, categoryId: firstCategory() }
        : { kind },
    );

  const input = toEntryInput(values);
  const errors = validateEntry(input, categories);
  // Adds clear instantly, so let the next one go while the previous write is in flight;
  // edits wait for their save.
  const canSave = errors.length === 0 && (mode === "add" || !isSaving);
  const amountTouched = values.amount.trim() !== "";

  // Money in can be income, or a refund against one of the categories.
  const credit = values.kind === "credit";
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
    if (mode === "add") {
      // Money in is the exception, so the next entry is spending again.
      setValues((v) => ({
        ...v,
        amount: "",
        note: "",
        kind: "spend",
        categoryId: v.categoryId === INCOME_CATEGORY ? firstCategory() : v.categoryId,
      }));
      amountInput()?.focus();
    }
    try {
      await onSubmit(input);
    } catch (err) {
      reportError(err, {
        feature: "ledger_entry",
        action: mode === "add" ? "add_entry" : "edit_entry",
      });
      if (mode === "add") setValues(submitted);
      setFailed(true);
    }
  };

  return (
    <form
      ref={formRef}
      className={cx("EntryForm", `EntryForm--${mode}`, { "EntryForm--unfolded": onFold })}
      onSubmit={handleSubmit}
      onKeyDown={(e) => {
        if (e.key === "Escape" && onCancel && !isSaving) onCancel();
      }}
      noValidate
    >
      <div className="EntryForm__fields">
        {/* The date as text: a tap opens the OS calendar (PR #336 review). On phones it
            leads the add form, with [-] across from it. */}
        <div className="EntryForm__cell EntryForm__cell--date">
          {tip("date")}
          <PickerText
            type="date"
            aria-label="date"
            value={values.date}
            onChange={(date) => set({ date })}
          />
        </div>
        {onFold && (
          <button
            type="button"
            className="EntryForm__fold"
            aria-label="Close entry form"
            aria-expanded
            onClick={onFold}
          >
            [-]
          </button>
        )}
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
      {failed && <p className="EntryForm__error">Couldn't save that entry. Please try again.</p>}
    </form>
  );
};

export default EntryForm;
