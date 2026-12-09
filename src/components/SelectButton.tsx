import cx from "classnames";
import {
  ButtonHTMLAttributes,
  FocusEvent,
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
  /** A muted second part after the label, in the list only ("Thai Baht"). */
  detail?: string;
};

/**
 * A `>` search line on top of the open list (design-system Listbox): typing there
 * swaps the options for what `find` returns. For long lists such as every currency.
 */
export type SelectSearch = {
  find: (query: string) => ReadonlyArray<SelectOption>;
  /** The search line's accessible name ("find a currency"). */
  label: string;
  placeholder?: string;
  /** Shown when nothing matches what's typed. */
  empty?: string;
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
  search?: SelectSearch;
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
 *
 * With `search`, the open list has a `>` search line on top. Focus only moves into it
 * when it's tapped or a letter is typed (so a phone's keyboard doesn't jump up on every
 * open), or when it opens with no options, where typing is all there is to do; picking or Escape there brings focus back to the button. Moving between the
 * button and its search line isn't leaving the control, so `onBlur` skips it, and fires
 * when focus leaves the search line for anywhere else.
 */
const SelectButton = ({
  value,
  onChange,
  options,
  placeholder,
  anchor,
  className,
  after,
  search,
  disabled,
  onClick,
  onKeyDown,
  onBlur,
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
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const popId = `${listId}-pop`;

  const searching = !!search && query.trim() !== "";
  // What the list shows: the search's finds while something's typed, else the options.
  const shownOptions = searching ? search.find(query) : options;
  const chosen = options.findIndex((o) => o.value === value);
  const chosenShown = shownOptions.findIndex((o) => o.value === value);
  const anchorEl = anchor ?? buttonEl;
  const optionId = (i: number) => `${listId}-${i}`;

  const show = (byKey: boolean) => {
    setKeyed(byKey);
    setQuery("");
    const usable = enabledIndexes(options);
    setActive(usable.includes(chosen) ? chosen : (usable[0] ?? -1));
    setOpen(true);
  };

  const close = (refocus: boolean) => {
    setOpen(false);
    setQuery("");
    if (refocus && document.activeElement === searchRef.current) buttonEl?.focus();
  };

  const pick = (i: number) => {
    const option = shownOptions[i];
    if (!option || option.disabled) return;
    close(true);
    if (option.value !== value) onChange(option.value);
  };

  /** What's typed in the search line: the first enabled find becomes active. */
  const typeQuery = (text: string) => {
    setQuery(text);
    const finds = text.trim() && search ? search.find(text) : options;
    const usable = enabledIndexes(finds);
    const at = finds.findIndex((o) => o.value === value);
    setActive(text.trim() ? (usable[0] ?? -1) : usable.includes(at) ? at : (usable[0] ?? -1));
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
      if (buttonEl?.contains(target) || document.getElementById(popId)?.contains(target)) return;
      setOpen(false);
      setQuery("");
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [open, buttonEl, popId]);

  // Nothing listed until something's typed: the search line is the list.
  const searchOnly = !!search && options.length === 0;
  useEffect(() => {
    if (!open || !searchOnly) return;
    // A frame later: the list stays hidden (unfocusable) until Popover has placed it.
    const frame = requestAnimationFrame(() => searchRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open, searchOnly]);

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

  const inControl = (el: EventTarget | null) =>
    el instanceof Node &&
    (!!buttonEl?.contains(el) || !!document.getElementById(popId)?.contains(el));

  const handleBlur = (e: FocusEvent<HTMLButtonElement>) => {
    if (!inControl(e.relatedTarget)) onBlur?.(e);
  };

  const handleSearchBlur = (e: FocusEvent<HTMLInputElement>) => {
    if (inControl(e.relatedTarget) || !buttonEl) return;
    close(false);
    // As if from the button: callers look at where it sits (its row).
    onBlur?.({ ...e, target: buttonEl, currentTarget: buttonEl });
  };

  const step = (by: number) => {
    const usable = enabledIndexes(shownOptions);
    const at = usable.indexOf(active);
    const next = at < 0 ? (by > 0 ? usable[0] : usable[usable.length - 1]) : usable[at + by];
    if (next !== undefined) setActive(next);
  };

  // Keys in the search line: the list's arrows, Enter and Escape; the rest is typing.
  const handleSearchKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    setKeyed(true);
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        step(1);
        break;
      case "ArrowUp":
        e.preventDefault();
        step(-1);
        break;
      case "Enter":
        e.preventDefault();
        pick(active);
        break;
      case "Escape":
        e.preventDefault();
        e.stopPropagation();
        close(true);
        break;
      case "Tab":
        // Back to the button, so Tab moves on from the control, not from inside the list.
        e.preventDefault();
        close(true);
        break;
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    onKeyDown?.(e);
    if (e.defaultPrevented || disabled) return;
    const usable = enabledIndexes(options);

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
        close(false);
        break;
      case "Tab":
        close(false);
        break;
      default:
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
          if (search) {
            // A letter while open starts a search with it.
            e.preventDefault();
            typeQuery(e.key);
            searchRef.current?.focus();
            return;
          }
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
        aria-activedescendant={
          open && active >= 0 && active < shownOptions.length ? optionId(active) : undefined
        }
        // The chosen value, read as on a native select (it's type="button": never sent).
        value={value}
        className={cx("SelectButton", className, { "SelectButton--empty": chosen < 0 })}
        disabled={disabled}
        onClick={(e) => {
          onClick?.(e);
          if (e.defaultPrevented) return;
          if (open) close(false);
          // Enter and Space are handled on keydown, so a click here is a press.
          else show(false);
        }}
        onKeyDown={handleKeyDown}
        onBlur={handleBlur}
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
        onClose={() => close(false)}
        placement="bottom"
        align="start"
        className={cx("SelectList", { "SelectList--search": !!search })}
      >
        <div
          id={popId}
          // As wide as the frame it opens under, its own 2px frame included; never thinner
          // than 6em (a list of days under an inline `1 ▾`).
          style={{
            minWidth:
              minWidth === undefined
                ? "6em"
                : `max(6em, calc(${minWidth}px - 2 * var(--border-rule)))`,
          }}
        >
          {search && (
            <label className="SelectList__search">
              <span aria-hidden="true">&gt;</span>
              <input
                ref={searchRef}
                type="text"
                className="keep-case"
                role="combobox"
                aria-label={search.label}
                aria-autocomplete="list"
                aria-expanded={open}
                aria-controls={listId}
                aria-activedescendant={
                  active >= 0 && active < shownOptions.length ? optionId(active) : undefined
                }
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                placeholder={search.placeholder}
                value={query}
                onChange={(e) => typeQuery(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                onBlur={handleSearchBlur}
              />
            </label>
          )}
          <div
            id={listId}
            role="listbox"
            aria-label={button["aria-label"]}
            // Pressing an option mustn't take focus off the button (or the search line).
            onMouseDown={(e) => e.preventDefault()}
          >
            {searching && shownOptions.length === 0 && (
              <div className="SelectList__empty">{search.empty ?? "nothing matches"}</div>
            )}
            {shownOptions.map((o, i) => (
              <div
                key={o.value}
                id={optionId(i)}
                role="option"
                data-value={o.value}
                aria-selected={i === chosenShown}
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
                {o.detail && <span className="SelectList__detail">{o.detail}</span>}
              </div>
            ))}
          </div>
        </div>
      </Popover>
    </>
  );
};

export default SelectButton;
