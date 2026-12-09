import cx from "classnames";
import {
  ButtonHTMLAttributes,
  KeyboardEvent,
  ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import Popover from "./Popover";
import "./SelectButton.scss";

export type SelectOption = {
  value: string;
  label: string;
  disabled?: boolean;
  /** Drawn before the label, in the list and in the closed control (a friend's avatar). */
  icon?: ReactNode;
};

export type SelectButtonProps = Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "className" | "value" | "onChange" | "type" | "children"
> & {
  value: string;
  onChange: (value: string) => void;
  options: ReadonlyArray<SelectOption>;
  /** Shown while nothing is chosen. */
  placeholder?: string;
  /** The element the list opens under (the whole frame); the button itself without one. */
  anchor?: HTMLElement | null;
  className?: string;
  /** Drawn after the chosen label inside the button (the boxed select's ▾ cell). */
  after?: ReactNode;
};

const TYPE_AHEAD_MS = 700;

const enabledIndexes = (options: ReadonlyArray<SelectOption>) =>
  options.flatMap((o, i) => (o.disabled ? [] : [i]));

/**
 * The control under Select, InlineSelect and Amount's currency (2026-12): a button
 * that opens a drawn list in a Popover instead of the phone's own picker, so the open
 * list looks like the rest of the app. Focus stays on the button (a select-only
 * combobox): arrows move through the options, Enter or Space picks, Escape closes,
 * letters jump to an option. Pressing an option doesn't take focus off the button, so
 * a caller's onBlur still means "left the control".
 */
const SelectButton = ({
  value,
  onChange,
  options,
  placeholder,
  anchor,
  className,
  after,
  disabled,
  onClick,
  onKeyDown,
  ...button
}: SelectButtonProps) => {
  const listId = useId();
  const [buttonEl, setButtonEl] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  // A disabled control closes, and stays closed when it's enabled again (set while
  // rendering, as React allows for state that follows a prop).
  if (open && disabled) setOpen(false);
  const [active, setActive] = useState(-1);
  // The active option is ringed only for keyboard use: on a phone the inverted chosen
  // option is enough.
  const [keyed, setKeyed] = useState(false);
  const [minWidth, setMinWidth] = useState<number>();
  const typed = useRef({ text: "", at: 0 });

  const chosen = options.findIndex((o) => o.value === value);
  const anchorEl = anchor ?? buttonEl;
  const optionId = (i: number) => `${listId}-${i}`;

  const show = (byKey: boolean) => {
    setKeyed(byKey);
    const usable = enabledIndexes(options);
    setActive(usable.includes(chosen) ? chosen : (usable[0] ?? -1));
    setOpen(true);
  };

  const pick = (i: number) => {
    const option = options[i];
    if (!option || option.disabled) return;
    setOpen(false);
    if (option.value !== value) onChange(option.value);
  };

  // The list is as wide as the frame it opens under, following it (a phone turned round).
  // Measured before paint, so it never shows narrow first.
  useLayoutEffect(() => {
    if (!open || !anchorEl) return;
    const measure = () => setMinWidth(anchorEl.getBoundingClientRect().width);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(anchorEl);
    return () => observer.disconnect();
  }, [open, anchorEl]);

  // The list opens under a frame that can hold more than this button (Amount's number
  // field), and Popover only closes on presses outside that frame. So a press, or focus
  // moving, anywhere but the button or the list closes it here: tapping the number
  // mustn't leave the currency list open over the keyboard.
  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      const target = e.target as Node;
      if (buttonEl?.contains(target) || document.getElementById(listId)?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [open, buttonEl, listId]);

  // Keep the active option in view in a long list (thirty currencies).
  useEffect(() => {
    if (!open || active < 0) return;
    document.getElementById(`${listId}-${active}`)?.scrollIntoView?.({ block: "nearest" });
  }, [open, active, listId]);

  /** The next enabled option whose label starts with what's been typed, from `from`. */
  const matchTyped = (key: string, from: number) => {
    const now = Date.now();
    const t = typed.current;
    t.text = now - t.at > TYPE_AHEAD_MS ? key : t.text + key;
    t.at = now;
    const text = t.text.toLowerCase();
    // A fresh letter looks past the current option; a longer prefix may stay on it.
    const start = t.text.length === 1 ? from + 1 : from;
    for (let n = 0; n < options.length; n++) {
      const i = (((start + n) % options.length) + options.length) % options.length;
      const o = options[i];
      if (!o.disabled && o.label.toLowerCase().startsWith(text)) return i;
    }
    return -1;
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    onKeyDown?.(e);
    if (e.defaultPrevented || disabled) return;
    const usable = enabledIndexes(options);
    const step = (by: number) => {
      const at = usable.indexOf(active);
      const next = at < 0 ? (by > 0 ? usable[0] : usable[usable.length - 1]) : usable[at + by];
      if (next !== undefined) setActive(next);
    };

    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        show(true);
      } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        // As a native select does: typing picks without opening.
        const i = matchTyped(e.key, chosen);
        if (i >= 0) {
          e.preventDefault();
          pick(i);
        }
      }
      return;
    }

    setKeyed(true);
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        step(1);
        break;
      case "ArrowUp":
        e.preventDefault();
        if (e.altKey) pick(active);
        else step(-1);
        break;
      case "Home":
        e.preventDefault();
        if (usable.length) setActive(usable[0]);
        break;
      case "End":
        e.preventDefault();
        if (usable.length) setActive(usable[usable.length - 1]);
        break;
      case "Enter":
      case " ":
        e.preventDefault();
        pick(active);
        break;
      case "Escape":
        // Only the list closes: not a sheet it was opened from.
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        break;
      case "Tab":
        setOpen(false);
        break;
      default:
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
          const i = matchTyped(e.key, active);
          if (i >= 0) {
            e.preventDefault();
            setActive(i);
          }
        }
    }
  };

  const shown = chosen >= 0 ? options[chosen].label : placeholder;
  const shownIcon = chosen >= 0 ? options[chosen].icon : undefined;

  return (
    <>
      <button
        ref={setButtonEl}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && active >= 0 ? optionId(active) : undefined}
        // The chosen value, read as on a native select (it's type="button": never sent).
        value={value}
        className={cx("SelectButton", className, { "SelectButton--empty": chosen < 0 })}
        disabled={disabled}
        onClick={(e) => {
          onClick?.(e);
          if (e.defaultPrevented) return;
          if (open) setOpen(false);
          // Enter and Space are handled on keydown, so a click here is a press.
          else show(false);
        }}
        onKeyDown={handleKeyDown}
        {...button}
      >
        {shownIcon && (
          <span className="SelectButton__icon" aria-hidden="true">
            {shownIcon}
          </span>
        )}
        <span className="SelectButton__value">{shown}</span>
        {after}
      </button>
      <Popover
        anchor={anchorEl}
        open={open}
        onClose={() => setOpen(false)}
        placement="bottom"
        align="start"
        className="SelectList"
      >
        <div
          id={listId}
          role="listbox"
          aria-label={button["aria-label"]}
          // As wide as the frame it opens under, its own 2px frame included; never thinner
          // than 6em (a list of days under an inline `1 ▾`).
          style={{
            minWidth:
              minWidth === undefined
                ? "6em"
                : `max(6em, calc(${minWidth}px - 2 * var(--border-rule)))`,
          }}
          // Pressing an option mustn't take focus off the button.
          onMouseDown={(e) => e.preventDefault()}
        >
          {options.map((o, i) => (
            <div
              key={o.value}
              id={optionId(i)}
              role="option"
              data-value={o.value}
              aria-selected={i === chosen}
              aria-disabled={o.disabled || undefined}
              className={cx("SelectList__option", {
                "SelectList__option--active": keyed && i === active,
              })}
              onPointerEnter={() => !o.disabled && setActive(i)}
              onClick={() => pick(i)}
            >
              {o.icon && (
                <span className="SelectList__icon" aria-hidden="true">
                  {o.icon}
                </span>
              )}
              {o.label}
            </div>
          ))}
        </div>
      </Popover>
    </>
  );
};

export default SelectButton;
