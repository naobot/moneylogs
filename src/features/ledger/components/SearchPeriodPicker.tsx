import Field from "@/components/Field";
import Segmented from "@/components/Segmented";
import { monthKeyOf } from "@/utils/ledger";
import {
  formatSearchPeriod,
  SEARCH_PERIOD_KINDS,
  SearchPeriod,
  SearchPeriodKind,
  shiftSearchPeriod,
  switchSearchPeriod,
} from "@/utils/searchPeriod";
import PeriodNav from "./PeriodNav";

const LABELS: Record<SearchPeriodKind, string> = {
  all: "all",
  year: "year",
  month: "month",
  range: "dates",
};

type SearchPeriodPickerProps = {
  period: SearchPeriod;
  onChange: (next: SearchPeriod) => void;
  /** Today, in the person's timezone ("YYYY-MM-DD"). */
  today: string;
  /** The log's first entry's day, so stepping back stops there; none while loading. */
  earliest?: string;
};

/**
 * Which dates a log search looks through: all | year | month | dates. A year or a
 * month steps with ‹ › as on stats (back to the log's first entry, on to today); dates
 * are a from and a to, either left open.
 */
export const SearchPeriodPicker = ({
  period,
  onChange,
  today,
  earliest,
}: SearchPeriodPickerProps) => (
  <div className="LedgerSearch__period">
    <Segmented
      weight="sub"
      aria-label="Dates searched"
      value={period.kind}
      options={SEARCH_PERIOD_KINDS.map((kind) => ({ id: kind, label: LABELS[kind] }))}
      onChange={(kind) => onChange(switchSearchPeriod(period, kind, today))}
    />
    {(period.kind === "year" || period.kind === "month") && (
      <SteppedPeriod period={period} onChange={onChange} today={today} earliest={earliest} />
    )}
    {period.kind === "range" && (
      <div className="LedgerSearch__range">
        <Field
          type="date"
          label="From"
          value={period.from}
          max={period.to || today}
          onChange={(e) => onChange({ ...period, from: e.target.value })}
        />
        <Field
          type="date"
          label="To"
          value={period.to}
          min={period.from || undefined}
          max={today}
          onChange={(e) => onChange({ ...period, to: e.target.value })}
        />
      </div>
    )}
  </div>
);

const SteppedPeriod = ({
  period,
  onChange,
  today,
  earliest,
}: SearchPeriodPickerProps & { period: Extract<SearchPeriod, { kind: "year" | "month" }> }) => {
  // Compared as keys of the period's own length: "2026" or "2026-11".
  const keyOf = (date: string) => (period.kind === "year" ? date.slice(0, 4) : monthKeyOf(date));
  const current = keyOf(today);
  return (
    <PeriodNav
      label={formatSearchPeriod(period)}
      kind={period.kind}
      onPrevious={
        !earliest || period.key > keyOf(earliest)
          ? () => onChange(shiftSearchPeriod(period, -1))
          : undefined
      }
      onNext={period.key < current ? () => onChange(shiftSearchPeriod(period, 1)) : undefined}
      current={
        period.key === current
          ? undefined
          : { label: `this ${period.kind}`, onClick: () => onChange({ ...period, key: current }) }
      }
    />
  );
};

export default SearchPeriodPicker;
