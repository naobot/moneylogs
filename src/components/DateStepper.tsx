import cx from "classnames";
import { ReactNode } from "react";
import dayjs from "@/utils/configuredDayjs";
import { useDateFormat } from "@/utils/dateFormat";
import { FieldFrame } from "./Field";
import "./DateStepper.scss";

type DateStepperProps = {
  label: ReactNode;
  /** YYYY-MM-DD. */
  value: string;
  onChange: (value: string) => void;
  hint?: ReactNode;
  error?: ReactNode;
  disabled?: boolean;
  className?: string;
};

/**
 * A date (2026-11 audit, C10): ‹ and › step a day either way, and the date between them
 * is a native date input drawn as text, so tapping it opens the OS calendar. Solid, like
 * a select: you choose a date, you don't type it.
 */
const DateStepper = ({
  label,
  value,
  onChange,
  hint,
  error,
  disabled,
  className,
}: DateStepperProps) => {
  const { formatDate } = useDateFormat();
  const day = dayjs(value);
  const step = (by: number) => onChange(day.add(by, "day").format("YYYY-MM-DD"));
  return (
    <FieldFrame
      label={label}
      hint={hint}
      error={error}
      disabled={disabled}
      className={cx("DateStepper", className)}
    >
      {({ inputId, describedBy }) => (
        <span className="Field__box Field__box--chosen DateStepper__box">
          <button
            type="button"
            className="DateStepper__step"
            aria-label="Previous day"
            disabled={disabled || !day.isValid()}
            onClick={() => step(-1)}
          >
            ‹
          </button>
          <span className="DateStepper__day">
            {/* With the weekday where there's room, without it where there isn't. */}
            <span className="DateStepper__text DateStepper__text--long" aria-hidden="true">
              {day.isValid() ? formatDate(day, { year: false }) : ""}
            </span>
            <span className="DateStepper__text DateStepper__text--short" aria-hidden="true">
              {day.isValid() ? formatDate(day, { year: false, weekday: false }) : ""}
            </span>
            <input
              id={inputId}
              type="date"
              className="DateStepper__native"
              value={value}
              disabled={disabled}
              aria-invalid={error ? true : undefined}
              aria-describedby={describedBy}
              // Safari reports an empty value while a part of the date is mid-edit (and
              // some pickers offer "clear"): the stepper always holds a date, so keep the
              // last whole one.
              onChange={(e) => {
                if (e.target.value) onChange(e.target.value);
              }}
              // The date's parts are invisible here, so the arrows can't edit one you
              // can't see: ↑ and ↓ step a day, like › and ‹.
              onKeyDown={(e) => {
                if ((e.key === "ArrowUp" || e.key === "ArrowDown") && day.isValid()) {
                  e.preventDefault();
                  step(e.key === "ArrowUp" ? 1 : -1);
                }
              }}
              // Desktop browsers open the calendar only from their own icon, which is
              // hidden here: open it from anywhere on the date.
              onClick={(e) => {
                try {
                  e.currentTarget.showPicker?.();
                } catch {
                  // Not allowed here (e.g. inside a cross-origin frame): typing still works.
                }
              }}
            />
          </span>
          <button
            type="button"
            className="DateStepper__step"
            aria-label="Next day"
            disabled={disabled || !day.isValid()}
            onClick={() => step(1)}
          >
            ›
          </button>
        </span>
      )}
    </FieldFrame>
  );
};

export default DateStepper;
