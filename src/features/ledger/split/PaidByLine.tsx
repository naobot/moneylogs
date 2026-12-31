import { InlineSelect } from "@/components/Select";
import type { Participant, PaidByChoice } from "@/utils/split";
import "./split.scss";

/** The payer select's "someone new…": never a person's id. */
const SOMEONE_NEW = "__someone_new";
/** The share select's "custom…": opens the split sheet. */
const CUSTOM = "custom";

type PaidByLineProps = {
  /** Who paid: undefined for you. */
  paidBy: string | undefined;
  /** Who else can be named as the payer (the log's people, and a payer since removed). */
  payers: ReadonlyArray<Participant>;
  /** Pick who paid (undefined: you). */
  onPaidBy: (id: string | undefined) => void;
  /** "someone new…": left out, it isn't offered. */
  onSomeoneNew?: () => void;
  /** How it's split while someone else paid. */
  choice: PaidByChoice;
  /** The default's words ("half each": defaultChoiceLabel). */
  defaultLabel: string;
  /** The custom split's words, when one is set ("÷ custom"). */
  customLabel?: string;
  /** Pick the default or all mine; "custom" asks for the split sheet. */
  onChoice: (choice: PaidByChoice) => void;
  /** What it means for you, under the line ("You owe Mia 15 CAD. …"). */
  effect?: string;
};

/**
 * Who paid, in the entry form (split costs, Dec 2026: "paid by [you ▾] · [half each ▾]").
 * Shown in a log that splits costs once there's someone else who could have paid, so
 * logging what a friend paid for is one pick, not a trip through the split sheet. While
 * someone else paid, a second select says how much was yours: the default, all of it, or
 * a custom split from the sheet. Nothing saves until Add or Save.
 */
const PaidByLine = ({
  paidBy,
  payers,
  onPaidBy,
  onSomeoneNew,
  choice,
  defaultLabel,
  customLabel,
  onChoice,
  effect,
}: PaidByLineProps) => (
  <div className="PaidByLine">
    <div className="PaidByLine__line">
      <span className="PaidByLine__label" aria-hidden="true">
        paid by
      </span>
      <InlineSelect
        aria-label="paid by"
        className="keep-case"
        value={paidBy ?? ""}
        options={[
          { value: "", label: "you" },
          ...payers.map((p) => ({ value: p.id, label: p.name ?? "…" })),
          ...(onSomeoneNew ? [{ value: SOMEONE_NEW, label: "someone new…" }] : []),
        ]}
        onChange={(id) => (id === SOMEONE_NEW ? onSomeoneNew?.() : onPaidBy(id || undefined))}
      />
      {paidBy && (
        <>
          <span className="PaidByLine__dot" aria-hidden="true">
            ·
          </span>
          <InlineSelect
            aria-label="how much was yours"
            value={choice}
            options={[
              { value: "default", label: defaultLabel },
              { value: "mine", label: "all mine" },
              {
                value: CUSTOM,
                label: choice === "custom" && customLabel ? customLabel : "custom…",
              },
            ]}
            onChange={(next) => onChoice(next as PaidByChoice)}
          />
        </>
      )}
    </div>
    {paidBy && effect && <p className="PaidByLine__effect">{effect}</p>}
  </div>
);

export default PaidByLine;
