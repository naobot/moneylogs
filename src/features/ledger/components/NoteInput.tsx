import cx from "classnames";
import { KeyboardEvent, PointerEvent, useEffect, useId, useMemo, useRef, useState } from "react";

import { FieldFrame } from "@/components/Field";
import Popover from "@/components/Popover";
import type { LedgerCategory, NoteSuggestion } from "@/types/ledger";
import { resolveCategory } from "@/utils/ledger";
import { matchNotes } from "@/utils/noteSuggest";

import "@/components/SelectButton.scss";
import "./NoteInput.scss";

type NoteInputProps = {
  label: string;
  value: string;
  onChange: (note: string) => void;
  /** Picked from the list: the form sets the note and, where it can, its category. */
  onPick: (suggestion: NoteSuggestion) => void;
  /** Your past notes in this log (useNoteSuggestions). */
  suggestions: Readonly<Record<string, NoteSuggestion>>;
  /** Money in: only notes last logged as money in are offered. */
  credit: boolean;
  categories: ReadonlyArray<LedgerCategory>;
  placeholder?: string;
  maxLength?: number;
};

/**
 * The entry form's note, offering your past notes in this log as you type. The list is
 * the design system's Select list (SelectList, on a Popover under the field), each option
 * with the category it was last logged under. Nothing is chosen, so no row is inverted:
 * the one you've arrowed to is ringed, as in any Select. Until you arrow in, Enter still
 * adds the entry as typed; then Enter or Tab takes that note. Escape closes the list and
 * keeps the text.
 */
export const NoteInput = ({
  label,
  value,
  onChange,
  onPick,
  suggestions,
  credit,
  categories,
  placeholder,
  maxLength,
}: NoteInputProps) => {
  const id = useId();
  const listId = `${id}-list`;
  const [box, setBox] = useState<HTMLSpanElement | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  // Set by the arrow keys: only a row reached by keyboard is scrolled into view.
  const arrowed = useRef(false);
  // Where the pointer last was over the list, to tell a real move from a row sliding
  // under a still mouse as the list scrolls.
  const pointerAt = useRef<{ x: number; y: number } | null>(null);

  const matches = useMemo(
    () => (open ? matchNotes(suggestions, value, credit) : []),
    [open, suggestions, value, credit],
  );
  const showList = matches.length > 0;

  // Keep the row you've arrowed to in view when the list scrolls (as SelectButton does):
  // focus stays in the field, so the browser won't scroll to it by itself. A row the
  // pointer is on is already in view, so hovering never scrolls.
  useEffect(() => {
    if (!arrowed.current) return;
    arrowed.current = false;
    if (!showList || active < 0) return;
    document.getElementById(`${id}-opt-${active}`)?.scrollIntoView?.({ block: "nearest" });
  }, [showList, active, id]);

  // Hover rings a row only when the pointer itself moves (Devin review on #373): when the
  // arrow keys scroll the list, rows slide under a still mouse, and the browser reports
  // them as entered (sometimes as moved, at the same spot). Taking those would swap the
  // row you arrowed to for whichever one is under the mouse, and Enter would pick it.
  const onPointerMove = (i: number) => (e: PointerEvent) => {
    const last = pointerAt.current;
    pointerAt.current = { x: e.clientX, y: e.clientY };
    if (last && last.x === e.clientX && last.y === e.clientY) return;
    setActive(i);
  };

  const close = () => {
    setOpen(false);
    setActive(-1);
    pointerAt.current = null;
  };

  const pick = (s: NoteSuggestion) => {
    onPick(s);
    close();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (!showList) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      // -1 (nothing ringed) is part of the cycle: back to just what's typed.
      const n = matches.length + 1;
      arrowed.current = true;
      setActive((i) => ((i + 1 + step + n) % n) - 1);
    } else if ((e.key === "Enter" || e.key === "Tab") && matches[active]) {
      e.preventDefault();
      pick(matches[active]);
    } else if (e.key === "Escape") {
      // Only the list closes: the form doesn't also take the Escape.
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  };

  return (
    <FieldFrame label={label} className="NoteInput">
      {({ inputId }) => (
        <span ref={setBox} className="Field__box">
          <input
            id={inputId}
            type="text"
            className="Field__input"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={showList}
            aria-controls={listId}
            aria-activedescendant={showList && matches[active] ? `${id}-opt-${active}` : undefined}
            autoComplete="off"
            maxLength={maxLength}
            placeholder={placeholder}
            value={value}
            onChange={(e) => {
              onChange(e.target.value);
              setActive(-1);
              setOpen(true);
            }}
            onKeyDown={onKeyDown}
            onBlur={close}
          />
          <Popover
            anchor={box}
            open={showList}
            onClose={close}
            placement="bottom"
            align="start"
            className="SelectList NoteInput__list"
          >
            <div
              id={listId}
              role="listbox"
              aria-label="past notes"
              // Exactly as wide as the field it opens under, its own 2px frame included:
              // a long note is cut short, never widening the list past the field.
              style={{
                width: box ? `calc(${box.offsetWidth}px - 2 * var(--border-rule))` : undefined,
              }}
              // Pressing an option mustn't take focus off the note.
              onMouseDown={(e) => e.preventDefault()}
            >
              {matches.map((s, i) => (
                <div
                  key={s.note}
                  id={`${id}-opt-${i}`}
                  role="option"
                  aria-selected={false}
                  className={cx("SelectList__option", "NoteInput__option", {
                    "SelectList__option--active": i === active,
                  })}
                  onPointerMove={onPointerMove(i)}
                  onClick={() => pick(s)}
                >
                  <span className="NoteInput__note keep-case">{s.note}</span>
                  <span className="NoteInput__category">
                    {resolveCategory(s.categoryId, categories).name}
                  </span>
                </div>
              ))}
            </div>
          </Popover>
        </span>
      )}
    </FieldFrame>
  );
};

export default NoteInput;
