import { KeyboardEvent, useState } from "react";

import Button from "@/components/Button";
import Check from "@/components/Check";
import Field from "@/components/Field";
import Modal from "@/components/Modal";
import Segmented from "@/components/Segmented";
import Select from "@/components/Select";
import type { EntrySplit, SplitParts } from "@/types/ledger";
import { Currency } from "@/types/user";
import { formatAmount } from "@/utils/ledgerEntries";
import {
  MAX_PERSON_NAME,
  paidByEffect,
  type Participant,
  type SheetMode,
  type SheetState,
  sheetError,
  sheetFrom,
  sheetShares,
  sheetSplit,
} from "@/utils/split";
import "./split.scss";

/** The default split for the entry with a given payer (undefined: you). */
export type SplitDefault = {
  /** The default proportions (its category's, else the log's). */
  parts: SplitParts;
  /** Where the default comes from, said at the bottom: "Food uses the log's split: equal." */
  note: string;
};

type SplitSheetProps = {
  isOpen: boolean;
  onClose: () => void;
  /**
   * The entry's split as the form holds it (a saved default included, so the sheet shows
   * the proportions the entry was logged with); null: today's default, for a new entry.
   */
  split: EntrySplit | null;
  /** Who paid: undefined for you. */
  paidBy: string | undefined;
  /**
   * Who else can be named as the payer (the log's people, and a payer since removed). Left
   * out, the sheet doesn't ask who paid (money in).
   */
  payers?: ReadonlyArray<Participant>;
  /** The default split, for whoever paid. */
  defaultFor: (paidBy: string | undefined) => SplitDefault;
  participants: ReadonlyArray<Participant>;
  /** Your uid. */
  you: string;
  amount: number;
  currency: Currency;
  /**
   * Adds a person without an account and gives back their id; rejects with a message to
   * show. Left out, the sheet offers no "someone new".
   */
  onAddPerson?: (name: string) => Promise<string>;
  /** Done: the entry's own split (null: the default), and who paid. */
  onDone: (split: EntrySplit | null, paidBy: string | undefined) => void;
  /** Open on "who paid?" to add someone new (the form's paid-by "someone new…"). */
  addingPayer?: boolean;
  /** The entry's category, for the effect line ("counts as your food spending"). */
  categoryName?: string;
};

const HINTS: Record<SheetMode, string> = {
  equal: "Everyone ticked pays the same.",
  shares: "Shares are weights: 2 pays twice what 1 does.",
  amounts: "Type what each person had.",
};

/** The paid-by select's "someone new…" option: never a person's id. */
const ADD_PERSON = "__add_person";

/**
 * Who paid for one entry and how it's split (2026-12, split costs; mockup SplitSheet).
 * It opens from the entry form's [÷], so an entry that isn't split looks as it always did
 * (split costs review). Who paid: you, someone in the log, or someone new added here. The
 * split: equal between those ticked, by shares, or by amounts that add up to the entry;
 * or just mine. Nothing is saved here: the form keeps it until Add or Save.
 */
export const SplitSheet = ({ isOpen, onClose, ...rest }: SplitSheetProps) => (
  <Modal isOpen={isOpen} onClose={onClose} className="SplitSheet">
    {/* Mounted per opening, so each starts from what the form holds. */}
    {isOpen && <SplitSheetForm onClose={onClose} {...rest} />}
  </Modal>
);

const SplitSheetForm = ({
  onClose,
  split,
  paidBy,
  payers,
  defaultFor,
  participants,
  you,
  amount,
  currency,
  onAddPerson,
  onDone,
  addingPayer,
  categoryName,
}: Omit<SplitSheetProps, "isOpen">) => {
  const [paid, setPaid] = useState(paidBy);
  // The split the sheet opened on. A stamped default follows a new payer, as it does in
  // the form (PR #420 review).
  const [base, setBase] = useState(split);
  // "All mine" holds whoever paid: someone else paying for something that's all yours
  // is what you owe them in full (split costs, Dec 2026).
  const [state, setState] = useState<SheetState>(() =>
    sheetFrom(split, defaultFor(paidBy).parts, participants),
  );
  // Done without a change keeps the entry's split as it was, never today's proportions
  // (PR #420 review).
  const [touched, setTouched] = useState(false);
  const error = sheetError(state, amount);
  const shares = sheetShares(state, amount, you, currency);
  const hasAmount = Number.isFinite(amount) && amount > 0;
  const included = participants.filter((p) => (state.mine ? p.you : state.included[p.id]));
  const typedSum = included.reduce(
    (t, p) => t + (Number((state.values[p.id] ?? "").replace(/,/g, "")) || 0),
    0,
  );
  const set = (patch: Partial<SheetState>) => {
    setTouched(true);
    setState((s) => ({ ...s, ...patch }));
  };
  const nameOf = (p: Participant) => (p.you ? "you" : (p.name ?? "…"));
  const payer = paid ? payers?.find((p) => p.id === paid) : undefined;

  const pay = (id: string | undefined) => {
    setPaid(id);
    if (touched) return;
    // Untouched, the sheet shows the default for whoever paid.
    const next = base?.mode === "default" ? null : base;
    setBase(next);
    setState(sheetFrom(next, defaultFor(id).parts, participants));
  };

  // "Someone new": as who paid (from the select), or to split with (under the list).
  const [adding, setAdding] = useState<null | "payer" | "split">(
    addingPayer && onAddPerson ? "payer" : null,
  );
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const startAdding = (as: "payer" | "split") => {
    setAdding(as);
    setName("");
    setAddError(null);
  };
  const add = async () => {
    if (!onAddPerson || !name.trim() || saving) return;
    setSaving(true);
    setAddError(null);
    try {
      const id = await onAddPerson(name.trim());
      if (adding === "payer") pay(id);
      else
        set({
          included: { ...state.included, [id]: true },
          values: { ...state.values, [id]: state.mode === "shares" ? "1" : "" },
          mine: false,
        });
      setAdding(null);
    } catch (err) {
      setAddError(err instanceof Error ? err.message : "Couldn't add them. Please try again.");
    } finally {
      setSaving(false);
    }
  };
  // Enter adds them and stays in the sheet: it mustn't reach the entry form.
  const onNameKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    e.stopPropagation();
    void add();
  };

  return (
    <>
      <Modal.Header
        title={hasAmount ? `Split ${formatAmount(amount, currency)}` : "Split this entry"}
      />
      <Modal.Body className="SplitSheet__body">
        {payers && (
          <div className="SplitSheet__paid">
            <Select
              label="paid by"
              value={paid ?? ""}
              options={[
                { value: "", label: "you" },
                ...payers.map((p) => ({ value: p.id, label: p.name ?? "…" })),
                ...(onAddPerson ? [{ value: ADD_PERSON, label: "someone new…" }] : []),
              ]}
              onChange={(id) => (id === ADD_PERSON ? startAdding("payer") : pay(id || undefined))}
            />
            {payer && (
              <p className="SplitSheet__effect">
                {paidByEffect(
                  payer.name ?? "they",
                  shares[you] ?? 0,
                  amount,
                  currency,
                  categoryName,
                )}
              </p>
            )}
          </div>
        )}
        {onAddPerson && adding && (
          <div className="SplitSheet__add">
            <Field
              label={adding === "payer" ? "who paid?" : "add someone"}
              placeholder="e.g. Mum"
              value={name}
              maxLength={MAX_PERSON_NAME}
              autoFocus
              autoComplete="off"
              disabled={saving}
              error={addError ?? undefined}
              hint="Someone without an account: family, a flatmate, a friend you lend to. Only this log's members see them."
              onKeyDown={onNameKey}
              onChange={(e) => {
                setName(e.target.value);
                setAddError(null);
              }}
            />
            <div className="SplitSheet__addActions">
              <Button
                text="cancel"
                size="sm"
                variant="secondary"
                disabled={saving}
                onClick={() => setAdding(null)}
              />
              <Button
                text="Add"
                size="sm"
                loading={saving}
                disabled={!name.trim()}
                onClick={() => void add()}
              />
            </div>
          </div>
        )}
        <Segmented
          weight="sub"
          aria-label="split by"
          value={state.mode}
          onChange={(mode) => set({ mode, mine: false })}
          options={[
            { id: "equal", label: "equal" },
            { id: "shares", label: "shares" },
            { id: "amounts", label: "amounts" },
          ]}
        />
        <p className="SplitSheet__hint">
          {state.mine
            ? payer
              ? `It's all yours: ${payer.name ?? "they"} paid for you.`
              : "Only you pay for this one."
            : state.mode === "amounts" && hasAmount
              ? `${HINTS.amounts} They must add up to ${formatAmount(amount, currency)}.`
              : HINTS[state.mode]}
        </p>
        <ul className="SplitSheet__rows">
          {participants.map((p) => {
            const on = state.mine ? p.you : !!state.included[p.id];
            return (
              <li key={p.id} className="SplitSheet__row">
                <Check
                  checked={on}
                  disabled={state.mine}
                  onChange={(checked) =>
                    set({ included: { ...state.included, [p.id]: checked }, mine: false })
                  }
                >
                  <span className="keep-case">{nameOf(p)}</span>
                </Check>
                {on && !state.mine && state.mode !== "equal" && (
                  <input
                    className="LineInput SplitSheet__value"
                    inputMode="decimal"
                    aria-label={`${state.mode === "shares" ? "shares" : "amount"} for ${nameOf(p)}`}
                    value={state.values[p.id] ?? ""}
                    onChange={(e) => set({ values: { ...state.values, [p.id]: e.target.value } })}
                  />
                )}
                <span className="SplitSheet__share">
                  {on && shares[p.id] !== undefined ? formatAmount(shares[p.id], currency) : "—"}
                </span>
              </li>
            );
          })}
          {onAddPerson && !adding && (
            <li className="SplitSheet__row SplitSheet__row--add">
              <button
                type="button"
                className="SplitSheet__addLink"
                onClick={() => startAdding("split")}
              >
                + someone new
              </button>
            </li>
          )}
        </ul>
        <p className="SplitSheet__foot">
          <span>
            {state.mode === "amounts" && !state.mine && hasAmount
              ? error === "sum"
                ? `adds up to ${formatAmount(typedSum, currency)}, not ${formatAmount(amount, currency)}`
                : error
                  ? "check the amounts"
                  : `adds up to ${formatAmount(amount, currency)} ✓`
              : `${included.length} of ${participants.length} people`}
          </span>
          {hasAmount && <span>{formatAmount(amount, currency)}</span>}
        </p>
        <Check checked={state.mine} onChange={(mine) => set({ mine })}>
          {payer
            ? `all mine · ${payer.name ?? "they"} paid for you`
            : "just mine · nobody owes anything for it"}
        </Check>
        {error === "nobody" && <p className="error-message">Tick at least one person.</p>}
        {error === "bad-number" && (
          <p className="error-message">Use numbers above 0 for everyone ticked.</p>
        )}
        <p className="SplitSheet__note">
          {defaultFor(paid).note} Changing it here only changes this entry.
        </p>
        {base && base.mode !== "default" && (
          <Button
            text="Use the default"
            size="sm"
            variant="secondary"
            onClick={() => {
              onDone(null, paid);
              onClose();
            }}
          />
        )}
      </Modal.Body>
      <Modal.Actions>
        <Modal.CancelButton />
        <Button
          text="Done"
          variant="primary"
          disabled={(touched && !!error) || saving}
          onClick={() => {
            onDone(touched ? sheetSplit(state, you) : base, paid);
            onClose();
          }}
        />
      </Modal.Actions>
    </>
  );
};

export default SplitSheet;
