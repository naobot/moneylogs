import cx from "classnames";
import { ReactNode } from "react";
import "./ChoiceCards.scss";

export type ChoiceCardOption<Id extends string> = {
  id: Id;
  /** Bold, lowercase: "social", "financial". */
  title: ReactNode;
  /** A sentence or two of what it means. */
  lines?: ReadonlyArray<ReactNode>;
  /** Can't be picked: shown greyed, saying why in its lines. */
  disabled?: boolean;
};

type ChoiceCardsProps<Id extends string> = {
  "aria-label": string;
  options: ReadonlyArray<ChoiceCardOption<Id>>;
  /** None until the person picks. */
  value: Id | null;
  onChange: (id: Id) => void;
  className?: string;
};

/**
 * Big, different outcomes as cards (2026-11 audit, design-system ChoiceCard): each a 1px
 * frame whose whole card is the button, `( )` / `(•)` before its title, the chosen one
 * inverted. Hover inverts only where there's a real pointer. For answers that are one
 * sentence each, use RadioRows.
 */
const ChoiceCards = <Id extends string>({
  "aria-label": ariaLabel,
  options,
  value,
  onChange,
  className,
}: ChoiceCardsProps<Id>) => (
  <div role="radiogroup" aria-label={ariaLabel} className={cx("ChoiceCards", className)}>
    {options.map((option) => {
      const chosen = option.id === value;
      return (
        <button
          key={option.id}
          type="button"
          role="radio"
          aria-checked={chosen}
          disabled={option.disabled}
          className={cx("ChoiceCard", { "ChoiceCard--chosen": chosen })}
          onClick={() => onChange(option.id)}
        >
          <strong className="ChoiceCard__title">
            <span className="ChoiceCard__mark" aria-hidden="true">
              {chosen ? "(•)" : "( )"}
            </span>{" "}
            {option.title}
          </strong>
          {option.lines?.map((line, i) => (
            <span key={i} className="ChoiceCard__line">
              {line}
            </span>
          ))}
        </button>
      );
    })}
  </div>
);

export default ChoiceCards;
