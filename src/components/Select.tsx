import cx from "classnames";
import { ReactNode, useState } from "react";
import { FieldFrame } from "./Field";
import SelectButton, { SelectButtonProps, SelectOption } from "./SelectButton";

export type { SelectOption };

type SelectProps = Omit<SelectButtonProps, "anchor" | "after" | "id"> & {
  label: ReactNode;
  /** Shown, muted, while nothing is chosen ("pick a category…"). */
  placeholder?: string;
  hint?: ReactNode;
  error?: ReactNode;
  /** The control's id, when something outside finds it by one; generated otherwise. */
  id?: string;
};

/**
 * A boxed select (2026-11 audit, drawn list 2026-12): a 44px solid frame (solid: you
 * choose, not type) with a 40px ▾ cell. It opens the app's own list under the frame,
 * on phones too. While it's focused or open the frame goes 2px and the cell inverts (▴).
 */
const Select = ({ label, hint, error, disabled, className, id, ...select }: SelectProps) => {
  const [box, setBox] = useState<HTMLSpanElement | null>(null);
  return (
    <FieldFrame
      label={label}
      hint={hint}
      error={error}
      disabled={disabled}
      className={className}
      id={id}
    >
      {({ inputId, describedBy }) => (
        <span ref={setBox} className={cx("Field__box", "Field__box--chosen", "Select")}>
          <SelectButton
            id={inputId}
            className="Field__input Select__button"
            anchor={box}
            disabled={disabled}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            after={<span className="Select__cell" aria-hidden="true" />}
            {...select}
          />
        </span>
      )}
    </FieldFrame>
  );
};

type InlineSelectProps = Omit<SelectButtonProps, "anchor" | "after" | "placeholder"> & {
  /** There's no visible label inline, so the select needs a name. */
  "aria-label": string;
};

/**
 * An inline select for headers and rows (`JPY ▾`, `inbox only ▾`): bold text on a 1px
 * solid underline, in a 44px hit area. It opens the same drawn list as Select.
 */
export const InlineSelect = ({ className, ...select }: InlineSelectProps) => (
  <span className={cx("InlineSelect", className)}>
    <SelectButton className="InlineSelect__button" {...select} />
  </span>
);

export default Select;
