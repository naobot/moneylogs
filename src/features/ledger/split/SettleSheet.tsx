import { useEffect, useState } from "react";

import Amount from "@/components/Amount";
import Button from "@/components/Button";
import Field from "@/components/Field";
import Modal from "@/components/Modal";
import PickerText from "@/components/PickerText";
import Segmented from "@/components/Segmented";
import Select from "@/components/Select";
import { useLedgerEntryQuery, type EntryAuthor } from "@/hooks/useLedgerEntryQuery";
import type { LedgerEntry } from "@/types/ledger";
import type { Currency } from "@/types/user";
import { track } from "@/utils/analytics";
import {
  type BalanceRow,
  cashWords,
  directionOf,
  type Net,
  paymentSides,
  type SettleDirection,
  settleSuggestion,
  suggestWords,
  type Transfer,
} from "@/utils/balances";
import { MAX_NOTE_LENGTH, PAYMENTS_CATEGORY } from "@/utils/ledger";
import { formatAmount, parseAmount } from "@/utils/ledgerEntries";
import { reportError } from "@/utils/reportError";
import "./split.scss";

/** Where the sheet starts: a new payment (maybe from a settle-up line), or a saved one. */
export type SettleStart =
  | { kind: "new"; other?: string; currency?: Currency; direction?: SettleDirection }
  | { kind: "edit"; entry: LedgerEntry };

type SettleSheetProps = {
  /** Null: closed. */
  start: SettleStart | null;
  onClose: () => void;
  ledgerId: string;
  /** The log's currency, for a payment that doesn't start from a settle-up line. */
  defaultCurrency: Currency;
  author: EntryAuthor;
  /** Who you can pay or be paid by (everyone in the balances table but you). */
  candidates: ReadonlyArray<BalanceRow>;
  /** The settle-up plan, for the amount it suggests. */
  plan: ReadonlyArray<Transfer>;
  /** The balances, for a suggestion when the plan routes a debt through someone else. */
  net: Net | null | undefined;
  today: string;
  /** Where it was opened from, for analytics. */
  from: "balances" | "entries";
};

/**
 * Record a payment (split costs; mockup SettleSheet): someone paid you back or lent you
 * money, or you paid them. It's an entry under "loans & paybacks" with `from` and `to`, so
 * it shows in the list and counts as cash: paying is spending, being paid back comes off
 * it. Opened on a saved one, it edits or deletes it (only its author gets here).
 */
export const SettleSheet = ({ start, onClose, ...rest }: SettleSheetProps) => {
  // A save or delete in flight holds the sheet open (×, Escape, backdrop), as other
  // sheets that write do. The form reports it: it's mounted per opening, below the modal.
  const [busy, setBusy] = useState(false);
  return (
    <Modal isOpen={!!start} onClose={onClose} disabled={busy} className="SettleSheet">
      {/* Mounted per opening, so each starts from where it was opened. */}
      {start && <SettleForm start={start} onClose={onClose} onBusy={setBusy} {...rest} />}
    </Modal>
  );
};

const nameOf = (row: BalanceRow | undefined) => row?.name ?? (row ? "someone who left" : "them");

const SettleForm = ({
  start,
  onClose,
  ledgerId,
  defaultCurrency,
  author,
  candidates,
  plan,
  net,
  today,
  from,
  onBusy,
}: Omit<SettleSheetProps, "start"> & {
  start: SettleStart;
  onBusy: (busy: boolean) => void;
}) => {
  const you = author.uid;
  const editing = start.kind === "edit" ? start.entry : null;
  const opened = editing
    ? directionOf(editing, you)
    : {
        direction: start.kind === "new" ? (start.direction ?? "in") : "in",
        other: (start.kind === "new" && start.other) || candidates[0]?.id || "",
      };
  const [direction, setDirection] = useState<SettleDirection>(opened.direction);
  const [other, setOther] = useState(opened.other);
  const [currency, setCurrency] = useState<Currency>(
    (editing?.currency as Currency | undefined) ??
      (start.kind === "new" ? start.currency : undefined) ??
      defaultCurrency,
  );
  const suggestion = settleSuggestion(plan, net, you, other, currency, direction);
  const suggested = suggestion.amount;
  // Until something is typed, the amount follows what's owed.
  const [typed, setTyped] = useState<string | null>(editing ? String(editing.amount) : null);
  const amountText = typed ?? (suggested > 0 ? String(suggested) : "");
  const [date, setDate] = useState(editing?.date ?? today);
  const [note, setNote] = useState(editing?.note ?? "");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [failed, setFailed] = useState(false);
  const { addEntry, editEntry, deleteEntry } = useLedgerEntryQuery();
  const saving = addEntry.isLoading || editEntry.isLoading || deleteEntry.isLoading;
  useEffect(() => {
    onBusy(saving);
  }, [saving, onBusy]);
  // Closed (unmounted) mid-write can't happen while busy, but never leave it held.
  useEffect(() => () => onBusy(false), [onBusy]);

  const amount = parseAmount(amountText);
  const otherRow = candidates.find((c) => c.id === other);
  const otherName = nameOf(otherRow);
  const valid = !!other && Number.isFinite(amount) && amount > 0 && amount <= 1e9;
  const choices = candidates.some((c) => c.id === other)
    ? candidates
    : // A saved payment with someone no longer in the table (square, and gone).
      [
        ...candidates,
        { id: other, name: undefined, you: false, standing: "former" as const, amounts: {} },
      ];

  const save = async () => {
    if (!valid || saving) return;
    setFailed(false);
    const input = {
      amount,
      currency,
      categoryId: PAYMENTS_CATEGORY,
      kind: "payment" as const,
      date,
      note: note.trim() || undefined,
      ...paymentSides(direction, you, other),
    };
    try {
      if (editing) await editEntry.mutate({ ledgerId, entryId: editing.id, input });
      else await addEntry.mutate({ ledgerId, input, author });
      track("payment_recorded", {
        direction,
        with: otherRow?.standing ?? "former",
        from,
        edited: !!editing,
      });
      onClose();
    } catch (error) {
      reportError(error, {
        feature: "ledger_entry",
        action: editing ? "edit_payment" : "add_payment",
      });
      setFailed(true);
    }
  };

  const remove = async () => {
    if (!editing || saving) return;
    setFailed(false);
    try {
      await deleteEntry.mutate({ ledgerId, entryId: editing.id });
      onClose();
    } catch (error) {
      reportError(error, { feature: "ledger_entry", action: "delete_payment" });
      setFailed(true);
    }
  };

  if (confirmDelete && editing) {
    return (
      <>
        <Modal.Header
          title="delete payment"
          back={{ label: "payment", onClick: () => setConfirmDelete(false) }}
        />
        <Modal.Body>
          <p>
            Delete{" "}
            <strong>
              {formatAmount(editing.amount, editing.currency)} ·{" "}
              {direction === "in" ? `${otherName} paid you` : `you paid ${otherName}`}
            </strong>
            ? The balances go back to how they were without it.
          </p>
          {failed && (
            <p className="error-message">Couldn't delete it. Nothing changed: try again.</p>
          )}
        </Modal.Body>
        <Modal.Actions>
          <Modal.CancelButton
            text="back"
            onClick={() => setConfirmDelete(false)}
            closeOnClick={false}
          />
          <Button
            text="Delete"
            variant="danger"
            loading={deleteEntry.isLoading}
            disabled={saving}
            onClick={() => void remove()}
          />
        </Modal.Actions>
      </>
    );
  }

  return (
    <>
      <Modal.Header title={editing ? "edit payment" : "record a payment"} />
      <Modal.Body className="SettleSheet__body">
        <Segmented
          weight="sub"
          aria-label="which way"
          value={direction}
          onChange={(next) => setDirection(next)}
          options={[
            { id: "in", label: "paid me" },
            { id: "out", label: "I paid" },
          ]}
        />
        <Select
          label={direction === "in" ? "who paid you" : "who you paid"}
          value={other}
          options={choices.map((c) => ({
            value: c.id,
            label: c.standing === "former" ? `${nameOf(c)} · not in the log` : nameOf(c),
          }))}
          onChange={setOther}
        />
        <Amount
          label="amount"
          value={amountText}
          currency={currency}
          onChange={setTyped}
          onCurrencyChange={(next: Currency) => setCurrency(next)}
          placeholder="0"
          hint={other ? suggestWords(suggestion, otherName, currency, direction) : undefined}
        />
        <div className="SettleSheet__row">
          <div className="SettleSheet__date">
            <span className="Field__label">date</span>
            <PickerText type="date" aria-label="date" value={date} onChange={setDate} />
          </div>
          <Field
            label="note"
            maxLength={MAX_NOTE_LENGTH}
            placeholder="bank transfer"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
        <p className="SettleSheet__note">
          {cashWords(direction)}
          {otherRow?.standing === "member" && ` ${otherName} gets a notification.`}
        </p>
        {failed && <p className="error-message">Couldn't save it. Nothing changed: try again.</p>}
        {editing && (
          <Button
            text="Delete payment"
            size="sm"
            variant="danger"
            disabled={saving}
            onClick={() => setConfirmDelete(true)}
          />
        )}
      </Modal.Body>
      <Modal.Actions>
        <Modal.CancelButton />
        <Button
          text={editing ? "Save" : "Record"}
          variant="primary"
          disabled={!valid || saving}
          loading={addEntry.isLoading || editEntry.isLoading}
          onClick={() => void save()}
        />
      </Modal.Actions>
    </>
  );
};

export default SettleSheet;
