import { useRef } from "react";
import cx from "classnames";
import dayjs from "@/utils/configuredDayjs";
import { useDateFormat } from "@/utils/dateFormat";
import "./PickerText.scss";

type PickerTextProps = {
  type: "date" | "time";
  /** YYYY-MM-DD for a date, HH:mm for a time. */
  value: string;
  onChange: (value: string) => void;
  /** The input's name for screen readers ("date", "time"): there's no visible label. */
  "aria-label": string;
  disabled?: boolean;
  className?: string;
  /** Dates only: the earliest day allowed (YYYY-MM-DD). Anything earlier becomes it. */
  min?: string;
};

/**
 * A date or time drawn as text (PR #336 review): "tue 1 dec", "14:32", in a 44px tap
 * area with a dotted underline (tap to choose). A native input lies invisibly over it,
 * so a tap opens the phone's own date or time picker; desktop browsers open theirs via
 * showPicker. No label: what it is reads from the value.
 */
const PickerText = ({
  type,
  value,
  onChange,
  "aria-label": ariaLabel,
  disabled,
  className,
  min,
}: PickerTextProps) => {
  // The picker greys out earlier days, but typing or a stepped day can still reach one.
  const pick = (next: string) => onChange(type === "date" && min && next < min ? min : next);
  const { formatDate, formatTime } = useDateFormat();
  const moment = type === "date" ? dayjs(value) : dayjs(`2000-01-01T${value}`);
  const shown = !moment.isValid()
    ? ""
    : type === "date"
      ? formatDate(moment, { year: false })
      : formatTime(moment);
  // The pointer behind the next click: click events don't say so in every browser.
  const lastPointer = useRef<string | null>(null);
  const step = (by: number) => pick(moment.add(by, "day").format("YYYY-MM-DD"));

  return (
    <span className={cx("PickerText", `PickerText--${type}`, className)}>
      <span className="PickerText__text" aria-hidden="true">
        {shown}
      </span>
      <input
        type={type}
        className="PickerText__native"
        aria-label={ariaLabel}
        value={value}
        min={type === "date" ? min : undefined}
        disabled={disabled}
        // Safari reports an empty value while a part is mid-edit (and some pickers offer
        // "clear"): this always holds a value, so keep the last whole one.
        onChange={(e) => {
          if (e.target.value) pick(e.target.value);
        }}
        // A date's parts are invisible here, so the arrows can't edit one you can't see:
        // ↑ and ↓ step a day.
        onKeyDown={(e) => {
          if (
            type === "date" &&
            (e.key === "ArrowUp" || e.key === "ArrowDown") &&
            moment.isValid()
          ) {
            e.preventDefault();
            step(e.key === "ArrowUp" ? 1 : -1);
          }
        }}
        onPointerDown={(e) => {
          lastPointer.current = e.pointerType;
        }}
        // Desktop browsers open the picker only from their own icon, which is hidden here:
        // open it from anywhere on the text. Not after a touch: a phone has already opened
        // its picker for the tap, and showPicker would open it a second time once the
        // first closes.
        onClick={(e) => {
          const pointer = lastPointer.current;
          lastPointer.current = null;
          if (pointer === "touch" || pointer === "pen") return;
          try {
            e.currentTarget.showPicker?.();
          } catch {
            // Not allowed here (e.g. inside a cross-origin frame): typing still works.
          }
        }}
      />
    </span>
  );
};

export default PickerText;
