import { useState } from "react";

import Button from "@/components/Button";
import Check from "@/components/Check";
import Modal from "@/components/Modal";
import Segmented from "@/components/Segmented";
import type { EntrySplit, SplitParts } from "@/types/ledger";
import { Currency } from "@/types/user";
import { formatAmount } from "@/utils/ledgerEntries";
import {
  type Participant,
  type SheetMode,
  type SheetState,
  sheetError,
  sheetFrom,
  sheetShares,
  sheetSplit,
} from "@/utils/split";
import "./split.scss";

type SplitSheetProps = {
  isOpen: boolean;
  onClose: () => void;
  /**
   * The entry's split as the form holds it (a saved default included, so the sheet shows
   * the proportions the entry was logged with); null: today's default, for a new entry.
   */
  split: EntrySplit | null;
  /** You paid: "just mine" is offered only then (someone else paying is never yours alone). */
  youPaid: boolean;
  /** The default proportions for this entry (its category's, else the log's). */
  defaultParts: SplitParts;
  /** Where the default comes from, said at the bottom: "Food uses the log's split: equal." */
  defaultNote: string;
  participants: ReadonlyArray<Participant>;
  /** Your uid. */
  you: string;
  amount: number;
  currency: Currency;
  /** Done: the entry's own split, or null to go back to the default. */
  onDone: (split: EntrySplit | null) => void;
};

const HINTS: Record<SheetMode, string> = {
  equal: "Everyone ticked pays the same.",
  shares: "Shares are weights: 2 pays twice what 1 does.",
  amounts: "Type what each person had.",
};

/**
 * How one entry is split (2026-12, split costs; mockup SplitSheet): equal between those
 * ticked, by shares, or by amounts that add up to the entry; or just mine. Nothing is
 * saved here: the form keeps it until Add or Save.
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
  youPaid,
  defaultParts,
  defaultNote,
  participants,
  you,
  amount,
  currency,
  onDone,
}: Omit<SplitSheetProps, "isOpen">) => {
  const [state, setState] = useState<SheetState>(() => {
    const opened = sheetFrom(split, defaultParts, participants);
    return youPaid ? opened : { ...opened, mine: false };
  });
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

  return (
    <>
      <Modal.Header
        title={hasAmount ? `Split ${formatAmount(amount, currency)}` : "Split this entry"}
      />
      <Modal.Body className="SplitSheet__body">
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
            ? "Only you pay for this one."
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
        {youPaid && (
          <Check checked={state.mine} onChange={(mine) => set({ mine })}>
            just mine · nobody owes anything for it
          </Check>
        )}
        {error === "nobody" && <p className="error-message">Tick at least one person.</p>}
        {error === "bad-number" && (
          <p className="error-message">Use numbers above 0 for everyone ticked.</p>
        )}
        <p className="SplitSheet__note">{defaultNote} Changing it here only changes this entry.</p>
        {split && split.mode !== "default" && (
          <Button
            text="Use the default"
            size="sm"
            variant="secondary"
            onClick={() => {
              onDone(null);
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
          disabled={touched && !!error}
          onClick={() => {
            onDone(touched ? sheetSplit(state, you) : split);
            onClose();
          }}
        />
      </Modal.Actions>
    </>
  );
};

export default SplitSheet;
