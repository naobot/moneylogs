import cx from "classnames";
import { LoadingDots } from "@/components/LoadingDots";
import { KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from "react";

import { usePlaceIndex } from "@/hooks/usePlaceIndex";
import { buildPlaceIndex, Place, placeDetail, placeLabel, searchPlaces } from "@/utils/citySearch";
import dayjs from "@/utils/configuredDayjs";
import { useDateFormat } from "@/utils/dateFormat";
import { utcOffsetLabel } from "@/utils/timezone";
import SectionLabel from "./SectionLabel";

import "./PlacePicker.scss";

type PlacePickerProps = {
  label: string;
  /** The IANA zone currently chosen. */
  timezone: string | null | undefined;
  /** How the chosen place reads ("Kyoto, Japan"); the zone id is shown when there's none. */
  place?: string | null;
  onChange: (place: Place) => void;
  placeholder?: string;
  /**
   * The post editor's: a design-system field (caption label, 44px dashed box) whose list
   * floats under the box, no wider than it, and no "there now" footer.
   */
  compact?: boolean;
  /**
   * The searchable listbox (2026-11 audit), for a page with room: the label as a section
   * label, a 2px container with a `>` search line on top and the options always shown
   * under it, the chosen place inverted. Without it, a field whose list drops down.
   */
  listbox?: boolean;
  /**
   * The person's profile zone, offered before typing as "Use my profile timezone". The
   * caller passes it only when the choice is away from it (another zone, or a named city
   * even in the profile's zone), since only the caller knows whether a city is named.
   */
  profileTimezone?: string | null;
  autoFocus?: boolean;
};

type Option = { place: Place; label: string; detail: string; chosen?: boolean };

const EMPTY_INDEX = buildPlaceIndex({ v: 1, tz: [], regions: [], countries: {}, rows: [] });

const guessZone = (): string | null => {
  try {
    return dayjs.tz.guess() || null;
  } catch {
    return null;
  }
};

/**
 * Type a city, pick it from a short list, and its timezone comes with it. Bare IANA zone
 * names also match, for towns too small for the list. Unset shows the warning frame.
 */
export const PlacePicker = ({
  label,
  timezone,
  place,
  onChange,
  placeholder = "Type your city",
  compact,
  listbox = false,
  profileTimezone,
  autoFocus,
}: PlacePickerProps) => {
  const { status, index } = usePlaceIndex();
  const { formatTime } = useDateFormat();
  const id = useId();
  const inputId = `${id}-input`;
  const listId = `${id}-list`;
  const rootRef = useRef<HTMLDivElement>(null);

  // The input shows the chosen place until the user types; `draft` is what they typed.
  const shown = place || timezone || "";
  const [draft, setDraft] = useState<string | null>(null);
  const query = draft ?? (listbox ? "" : shown);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  // Clock for the local times shown; refreshed whenever the picker is focused or used.
  const [now, setNow] = useState(() => Date.now());

  const close = () => {
    setOpen(false);
    setDraft(null);
  };

  useEffect(() => {
    // The listbox's list is part of the page, so clicking away leaves the search as it is.
    if (!open || listbox) return;
    const onOutside = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) {
        setOpen(false);
        setDraft(null);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, [open, listbox]);

  const typed = draft !== null && (listbox || draft !== shown);
  const options: Option[] = useMemo(() => {
    if (!typed || !query.trim()) {
      // Before typing, offer the profile's zone (when given: see the prop) and this
      // device's when it isn't the chosen one. A device on the profile's zone is offered
      // once, as the profile's.
      const device = guessZone();
      const zoneOption = (tz: string, label: string): Option => ({
        place: { kind: "zone", name: tz, timezone: tz },
        label,
        detail: tz,
      });
      const suggestion: Option[] = [
        ...(profileTimezone ? [zoneOption(profileTimezone, "Use my profile timezone")] : []),
        ...(device && device !== timezone && device !== profileTimezone
          ? [zoneOption(device, "Use this device's timezone")]
          : []),
      ];
      // The listbox always shows what's chosen, as its first (inverted) row.
      const current: Option[] =
        listbox && timezone
          ? [
              {
                place: { kind: "zone", name: timezone, timezone },
                label: place || timezone,
                detail: place ? timezone : "timezone",
                chosen: true,
              },
            ]
          : [];
      return [...current, ...suggestion];
    }
    return searchPlaces(index ?? EMPTY_INDEX, query).map((p) => ({
      place: p,
      label: placeLabel(p),
      detail: placeDetail(p),
      chosen: listbox && p.timezone === timezone && placeLabel(p) === place,
    }));
  }, [typed, query, index, timezone, place, listbox, profileTimezone]);

  const zoneTime = (tz: string) => {
    try {
      return `${utcOffsetLabel(tz, now)} · ${formatTime(dayjs(now).tz(tz))}`;
    } catch {
      return "";
    }
  };

  const pick = (option: Option) => {
    if (option.chosen && !typed) return;
    onChange(option.place);
    setNow(Date.now());
    // The parent's new place/timezone flows back in through `shown`.
    close();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      if (!options.length) return;
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((i) => (i + step + options.length) % options.length);
    } else if (e.key === "Enter") {
      if (open && options[active]) {
        e.preventDefault();
        pick(options[active]);
      }
    } else if (e.key === "Escape") {
      if (open) {
        e.preventDefault();
        close();
      }
    } else if (e.key === "Tab") {
      close();
    }
  };

  const searching = typed && !!query.trim();
  const showList = open && (options.length > 0 || searching);

  const optionRows = options.map((option, i) => (
    <li
      key={`${option.place.kind}-${option.label}-${option.detail}-${i}`}
      id={`${id}-opt-${i}`}
      role="option"
      aria-selected={listbox ? !!option.chosen : i === active}
      className={cx("PlacePicker__option", {
        "PlacePicker__option--active": i === active,
        "PlacePicker__option--chosen": option.chosen,
      })}
      // mousedown, not click, so the input doesn't blur and close the list first.
      onMouseDown={(e) => {
        e.preventDefault();
        pick(option);
      }}
      onMouseEnter={() => setActive(i)}
    >
      <span className="PlacePicker__optionText">
        <span className="PlacePicker__optionName keep-case">{option.label}</span>
        <span className="PlacePicker__optionDetail keep-case">{option.detail}</span>
      </span>
      <span className="PlacePicker__optionTime">{zoneTime(option.place.timezone)}</span>
    </li>
  ));
  const loadingRow = searching && status === "loading" && (
    <li className="PlacePicker__status" role="presentation">
      loading places
      <LoadingDots label="" />
    </li>
  );
  const noMatchRow = searching && status !== "loading" && !options.length && (
    <li className="PlacePicker__status" role="presentation">
      no matches. try a bigger city nearby, or a timezone like Europe/Paris
    </li>
  );

  const comboInput = (
    <input
      id={inputId}
      className={cx("keep-case", { Field__input: compact })}
      type="text"
      role="combobox"
      aria-autocomplete="list"
      aria-expanded={showList}
      aria-controls={listId}
      aria-activedescendant={showList && options[active] ? `${id}-opt-${active}` : undefined}
      autoComplete="off"
      spellCheck={false}
      autoFocus={autoFocus}
      placeholder={placeholder}
      value={query}
      onChange={(e) => {
        setDraft(e.target.value);
        setActive(0);
        setOpen(true);
      }}
      onFocus={(e) => {
        e.currentTarget.select();
        setNow(Date.now());
        setOpen(true);
      }}
      onKeyDown={onKeyDown}
    />
  );

  const comboList = showList && (
    <ul id={listId} role="listbox" className="PlacePicker__list">
      {loadingRow}
      {optionRows}
      {noMatchRow}
    </ul>
  );

  if (compact) {
    return (
      <div ref={rootRef} className="Field PlacePicker PlacePicker--compact">
        <label htmlFor={inputId} className="Field__label">
          {label}
        </label>
        <div className="Field__box PlacePicker__combo">
          {comboInput}
          {comboList}
        </div>
      </div>
    );
  }

  if (listbox) {
    const labelId = `${id}-label`;
    return (
      <div ref={rootRef} className="PlacePicker PlacePicker--listbox">
        <SectionLabel as="h3" id={labelId}>
          {/* App copy that says "I'm": lowercasing it would read "i'm". */}
          <span className="keep-case">{label}</span>
        </SectionLabel>
        <div
          className={cx("PlacePicker__box", { "PlacePicker__box--unset": !timezone })}
          onFocus={() => setNow(Date.now())}
        >
          <div className="PlacePicker__search">
            <span aria-hidden="true">&gt;</span>
            <input
              id={inputId}
              className="keep-case"
              type="text"
              role="combobox"
              aria-labelledby={labelId}
              aria-autocomplete="list"
              aria-expanded={options.length > 0 || searching}
              aria-controls={listId}
              aria-activedescendant={options[active] ? `${id}-opt-${active}` : undefined}
              autoComplete="off"
              spellCheck={false}
              autoFocus={autoFocus}
              placeholder={placeholder}
              value={query}
              onChange={(e) => {
                setDraft(e.target.value);
                setActive(0);
                setOpen(true);
              }}
              onKeyDown={onKeyDown}
            />
          </div>
          {(options.length > 0 || searching) && (
            <ul id={listId} role="listbox" aria-labelledby={labelId} className="PlacePicker__list">
              {loadingRow}
              {optionRows}
              {noMatchRow}
            </ul>
          )}
        </div>
        <p className="PlacePicker__zone">
          {timezone ? (
            <>
              <span className="keep-case">{timezone}</span> · {zoneTime(timezone)} there now
            </>
          ) : (
            "pick a place to set your timezone"
          )}
        </p>
      </div>
    );
  }

  return (
    <div
      ref={rootRef}
      className={cx("ControlledInput", "PlacePicker", {
        "ControlledInput--warning": !timezone,
      })}
    >
      <div className="ControlledInput__input PlacePicker__field">
        <label htmlFor={inputId}>{label}</label>
        <div className="PlacePicker__combo">
          {comboInput}
          {comboList}
        </div>
      </div>
      <p className="PlacePicker__zone">
        {timezone ? (
          <>
            <span className="keep-case">{timezone}</span> · {zoneTime(timezone)} there now
          </>
        ) : (
          "pick a place to set your timezone"
        )}
      </p>
    </div>
  );
};

export default PlacePicker;
