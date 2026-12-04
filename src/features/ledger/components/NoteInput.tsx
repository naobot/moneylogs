import cx from "classnames";
import { KeyboardEvent, useId, useMemo, useState } from "react";

import { FieldFrame } from "@/components/Field";
import type { LedgerCategory, NoteSuggestion } from "@/types/ledger";
import { resolveCategory } from "@/utils/ledger";
import { matchNotes } from "@/utils/noteSuggest";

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
 * The entry form's note, offering your past notes in this log as you type: a design-system
 * Field whose list floats under the box (44px options, the active one inverted), each with
 * the category it was last logged under. Nothing is highlighted until you arrow into the
 * list, so Enter still adds the entry as typed; with a row highlighted, Enter or Tab takes
 * it. Escape closes the list and keeps the text.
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
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  const matches = useMemo(
    () => (open ? matchNotes(suggestions, value, credit) : []),
    [open, suggestions, value, credit],
  );
  const showList = matches.length > 0;

  const close = () => {
    setOpen(false);
    setActive(-1);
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
      // -1 (nothing highlighted) is part of the cycle: back to just what's typed.
      const n = matches.length + 1;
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
        <span className="Field__box NoteInput__box">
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
          {showList && (
            <ul id={listId} role="listbox" aria-label="past notes" className="NoteInput__list">
              {matches.map((s, i) => (
                <li
                  key={s.note}
                  id={`${id}-opt-${i}`}
                  role="option"
                  aria-selected={i === active}
                  className={cx("NoteInput__option", { "NoteInput__option--active": i === active })}
                  // mousedown, not click, so the input doesn't blur and close the list first.
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pick(s);
                  }}
                  onMouseEnter={() => setActive(i)}
                >
                  <span className="NoteInput__note keep-case">{s.note}</span>
                  <span className="NoteInput__category">
                    {resolveCategory(s.categoryId, categories).name}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </span>
      )}
    </FieldFrame>
  );
};

export default NoteInput;
