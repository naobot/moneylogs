import { ReactNode } from "react";
import cx from "classnames";

import Icon, { IconType } from "@/components/Icon";
import Markdown from "@/components/Markdown";
import SectionLabel from "@/components/SectionLabel";
import Segmented from "@/components/Segmented";
import Switch from "@/components/Switch";
import { useSnowSeason } from "@/components/useSnowSeason";
import { formatAmount } from "@/utils/ledgerEntries";
import dayjs from "@/utils/configuredDayjs";
import { formatShortDate, formatTime, useDateFormat } from "@/utils/dateFormat";
import { DisplayFrom, track } from "@/utils/analytics";
import {
  CLOCKS,
  DATE_ORDERS,
  DisplayPrefs,
  ENTRY_ALIGNS,
  ENTRY_SIZES,
  EntrySize,
  setDisplayPrefs,
  TEXT_SIZES,
  UI_SIZES,
  useDisplayPrefs,
} from "@/utils/displayPrefs";
import {
  ColourTheme,
  COLOUR_THEMES,
  isColourTheme,
  markdownColorMode,
  setTheme,
  Theme,
  THEME_FAMILIES,
  THEME_LABELS,
  themesInFamily,
  useLastColourTheme,
  useTheme,
} from "@/utils/theme";

import "./DisplaySection.scss";

/** One-line summary for the Display section: "Riso · text M · UI M". */
export const displaySummary = (theme: Theme, prefs: DisplayPrefs) =>
  `${THEME_LABELS[theme]} · text ${SIZE_LABEL[prefs.textSize]} · UI ${SIZE_LABEL[prefs.uiSize]}`;

const SIZE_LABEL: Record<EntrySize, string> = { s: "S", m: "M", l: "L", xl: "XL" };
const SIZE_NAMES: Record<EntrySize, string> = {
  s: "small",
  m: "medium",
  l: "large",
  xl: "extra large",
};

/** Sample categories for the preview bar: four chart fills and the grouped rest. */
const SAMPLE_CHART = [
  { slot: "0", name: "groceries", share: 34 },
  { slot: "1", name: "eating out", share: 24 },
  { slot: "2", name: "transport", share: 18 },
  { slot: "3", name: "home", share: 12 },
  { slot: "rest", name: "other", share: 12 },
] as const;

// A fixed, unambiguous moment (day > 12, evening) so every option label reads clearly.
const SAMPLE_MOMENT = dayjs("2026-11-24T19:40:00");

const SAMPLE_ENTRY = "tofu, rice, eggs, and a bag of mandarins that won't last the week.";

/** A setting with its label on the left and its control on the right. */
const SettingRow = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="SettingRow">
    <span className="SettingRow__label" aria-hidden="true">
      {label}
    </span>
    <div className="SettingRow__control">{children}</div>
  </div>
);

/** A short multiple-choice setting: label left, a joined segmented control right. */
const Choice = <T extends string>({
  label,
  options,
  value,
  labelFor,
  ariaLabelFor,
  onChange,
  weight = "sub",
}: {
  label: string;
  weight?: "primary" | "sub";
  options: readonly T[];
  value: T;
  labelFor: (option: T) => string;
  ariaLabelFor?: (option: T) => string;
  onChange: (option: T) => void;
}) => (
  <SettingRow label={label}>
    <Segmented
      aria-label={label}
      weight={weight}
      value={value}
      onChange={onChange}
      options={options.map((id) => ({
        id,
        label: labelFor(id),
        ariaLabel: ariaLabelFor?.(id),
      }))}
    />
  </SettingRow>
);

type ThemeChoice = "paper" | "colour" | "night";

/** A theme option: its icon (sun, star, moon, as in the nav's toggle), then its name. */
const themeLabel = (icon: IconType, text: string) => (
  <>
    <Icon type={icon} size={16} />
    {text}
  </>
);

/**
 * Paper, colour or night shift: one segmented control. Colour goes back to the last colour
 * theme (the first one, the first time); /me shows the swatches to pick another.
 */
export const ThemeRow = () => {
  const theme = useTheme();
  const lastColour = useLastColourTheme();
  const value: ThemeChoice = isColourTheme(theme)
    ? "colour"
    : theme === "night"
      ? "night"
      : "paper";
  return (
    <Segmented<ThemeChoice>
      aria-label="Theme"
      className="ThemeRow"
      value={value}
      onChange={(choice) =>
        setTheme(choice === "colour" ? (lastColour ?? COLOUR_THEMES[0]) : choice)
      }
      options={[
        { id: "paper", label: themeLabel("sun", "paper"), ariaLabel: "paper" },
        { id: "colour", label: themeLabel("star", "colour"), ariaLabel: "colour" },
        { id: "night", label: themeLabel("moon", "night shift"), ariaLabel: "night shift" },
      ]}
    />
  );
};

/**
 * The colour themes as swatches, a row per family. Each chip wears its own theme
 * (data-theme scopes that theme's inks to the chip), so it previews the real pair; the
 * chosen one has a 2px frame.
 */
const ColourSwatches = ({ value }: { value: ColourTheme | null }) => (
  <div className="ThemeSwatches" role="group" aria-label="Colour">
    {THEME_FAMILIES.map((family) => (
      <div key={family} className="ThemeSwatches__family">
        <span className="ThemeSwatches__family-name">{family}</span>
        <div className="ThemeSwatches__grid">
          {themesInFamily(family).map((id) => (
            <button
              key={id}
              type="button"
              className={cx("ThemeSwatch", { "ThemeSwatch--active": value === id })}
              aria-pressed={value === id}
              onClick={() => setTheme(id)}
            >
              <span className="ThemeSwatch__chip" data-theme={id} aria-hidden="true">
                Aa
                <span className="ThemeSwatch__palette">
                  {[1, 2, 3, 4].map((n) => (
                    <span key={n} style={{ background: `var(--chart-${n})` }} />
                  ))}
                </span>
              </span>
              <span className="ThemeSwatch__label">{THEME_LABELS[id]}</span>
            </button>
          ))}
        </div>
      </div>
    ))}
  </div>
);

/**
 * Text size, UI size and entry text size: the rows that change how big things are. Shared
 * by /me Display and the nav menu's quick display settings (`from` tells them apart).
 */
export const SizeRows = ({
  from,
  weight,
}: {
  from: DisplayFrom;
  /** The quick display's rows are its main choices (2px); /me's are sub-choices. */
  weight?: "primary" | "sub";
}) => {
  const prefs = useDisplayPrefs();
  return (
    <>
      <Choice
        weight={weight}
        label="text"
        options={TEXT_SIZES}
        value={prefs.textSize}
        labelFor={(size) => SIZE_LABEL[size]}
        ariaLabelFor={(size) => `${SIZE_NAMES[size]} text`}
        onChange={(textSize) => {
          setDisplayPrefs({ textSize });
          track("text_size", { size: textSize, from });
        }}
      />
      <Choice
        weight={weight}
        label="UI"
        options={UI_SIZES}
        value={prefs.uiSize}
        labelFor={(size) => SIZE_LABEL[size]}
        ariaLabelFor={(size) => `${SIZE_NAMES[size]} UI`}
        onChange={(uiSize) => {
          setDisplayPrefs({ uiSize });
          track("ui_size", { size: uiSize, from });
        }}
      />
      <Choice
        weight={weight}
        label="entries"
        options={ENTRY_SIZES}
        value={prefs.entrySize}
        labelFor={(size) => SIZE_LABEL[size]}
        ariaLabelFor={(size) => `${SIZE_NAMES[size]} entry text`}
        onChange={(entrySize) => setDisplayPrefs({ entrySize })}
      />
    </>
  );
};

/**
 * The chosen look, live: today's bar, an entry, a category bar, and how times and dates
 * read. In the page's own theme, so it changes with every pick.
 */
const DisplayPreview = () => {
  const theme = useTheme();
  const { prefs, formatDate } = useDateFormat();
  const now = dayjs();
  return (
    <aside className="DisplayPreview" aria-label="Preview">
      <SectionLabel
        as="h3"
        aside={<span className="DisplayPreview__theme">{THEME_LABELS[theme]}</span>}
      >
        preview
      </SectionLabel>
      <div className="DisplayPreview__box">
        <SectionLabel as="div" variant="today" aside={formatAmount(3140, "JPY")}>
          today · {formatDate(now, { year: false }).toLowerCase()}
        </SectionLabel>
        <div className="DisplayPreview__entry">
          <strong>groceries</strong>
          <strong className="DisplayPreview__amount">{formatAmount(2180, "JPY")}</strong>
          <div className="DisplayPreview__note" data-color-mode={markdownColorMode(theme)}>
            <Markdown source={SAMPLE_ENTRY} />
          </div>
        </div>
        <span className="DisplayPreview__bar" role="img" aria-label="Sample chart">
          {SAMPLE_CHART.map((c) => (
            <span
              key={c.slot}
              className={`chart-fill-${c.slot}`}
              style={{ width: `${c.share}%` }}
            />
          ))}
        </span>
        <span className="DisplayPreview__caption">
          {formatTime(SAMPLE_MOMENT, prefs)} · {formatShortDate(SAMPLE_MOMENT, prefs)} · entries{" "}
          {prefs.entryAlign === "justify" ? "justified" : `${prefs.entryAlign}-aligned`}
        </span>
      </div>
      <p className="DisplaySection__hint">
        Updates as you change anything. Saved on this device only.
      </p>
    </aside>
  );
};

/**
 * Viewing preferences remembered on this device (2026-11 audit, S6), grouped: theme
 * (paper, colour or night shift; colour shows the swatches), sizes, and format (clock,
 * dates, entry alignment, colour charts, and winter snow while it's in season). Each short choice is a joined segmented control
 * with its label on the left. A live preview sits beside them on wide screens, under them
 * elsewhere.
 */
export const DisplaySection = () => {
  const theme = useTheme();
  // Only while there's snow to see: out of season the switch would give it away.
  const snowSeason = useSnowSeason();
  const { prefs } = useDateFormat();

  return (
    <div className="DisplaySection">
      <div className="DisplaySection__settings">
        <section className="DisplaySection__group" aria-labelledby="display-theme">
          <SectionLabel as="h3" id="display-theme">
            theme
          </SectionLabel>
          <ThemeRow />
          {isColourTheme(theme) && <ColourSwatches value={theme} />}
        </section>

        <div className="DisplaySection__pair">
          <section className="DisplaySection__group" aria-labelledby="display-sizes">
            <SectionLabel as="h3" id="display-sizes">
              sizes
            </SectionLabel>
            <SizeRows from="me" />
            <p className="DisplaySection__hint">
              Text sets the size of everything, like zooming in. UI sets the room around things:
              padding, rows and buttons. Entries sets what you wrote, relative to the rest.
            </p>
          </section>

          <section className="DisplaySection__group" aria-labelledby="display-format">
            <SectionLabel as="h3" id="display-format">
              format
            </SectionLabel>
            <Choice
              label="clock"
              options={CLOCKS}
              value={prefs.clock}
              labelFor={(clock) => formatTime(SAMPLE_MOMENT, { ...prefs, clock })}
              onChange={(clock) => setDisplayPrefs({ clock })}
            />
            <Choice
              label="dates"
              options={DATE_ORDERS}
              value={prefs.dateOrder}
              labelFor={(dateOrder) => formatShortDate(SAMPLE_MOMENT, { ...prefs, dateOrder })}
              onChange={(dateOrder) => setDisplayPrefs({ dateOrder })}
            />
            <Choice
              label="entry align"
              options={ENTRY_ALIGNS}
              value={prefs.entryAlign}
              labelFor={(align) => align}
              onChange={(entryAlign) => setDisplayPrefs({ entryAlign })}
            />
            <Switch
              label="colour charts"
              checked={prefs.charts === "colour"}
              onChange={(on) => {
                const charts = on ? "colour" : "mono";
                setDisplayPrefs({ charts });
                track("chart_colours", { charts });
              }}
            />
            {snowSeason && (
              <Switch
                label="winter snow"
                checked={prefs.snow === "on"}
                onChange={(on) => {
                  setDisplayPrefs({ snow: on ? "on" : "off" });
                  track("snow", { on });
                }}
              />
            )}
          </section>
        </div>
      </div>

      <DisplayPreview />
    </div>
  );
};

export default DisplaySection;
