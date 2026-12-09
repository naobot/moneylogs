import { Currency } from "@/types/user";
import { useCurrencyPicker } from "@/hooks/useCurrencyPicker";
import Select, { InlineSelect } from "./Select";
import "./CurrencySelect.scss";

type CurrencySelectProps = {
  /** Kept stable: tests and e2e find the select by it. */
  id: string;
  label: string;
  value: Currency;
  onChange: (currency: Currency) => void;
  disabled?: boolean;
  hint?: string;
  /** Codes not to offer. */
  exclude?: ReadonlyArray<Currency>;
  /** Codes to offer besides the person's own (the log's currency). */
  extra?: ReadonlyArray<Currency>;
  /** Add a currency picked from the search to the person's own (see useCurrencyPicker). */
  remember?: boolean;
  /** List the person's own currencies (see useCurrencyPicker). */
  listMine?: boolean;
};

/**
 * A currency picker: the boxed Select (2026-11 audit), label above, a 44px solid frame
 * with the ▾ cell. Its list is your own currencies with a search line for any other
 * (useCurrencyPicker).
 */
export const CurrencySelect = ({
  id,
  label,
  value,
  onChange,
  disabled,
  hint,
  exclude,
  extra,
  remember,
  listMine,
}: CurrencySelectProps) => {
  const picker = useCurrencyPicker({ value, onChange, exclude, extra, remember, listMine });
  return (
    <Select
      id={id}
      label={label}
      disabled={disabled}
      hint={hint}
      className="CurrencySelect"
      {...picker}
    />
  );
};

/** The inline form (`JPY ▾` in a row), over the same list and search. */
export const CurrencyInlineSelect = ({
  "aria-label": ariaLabel,
  value,
  onChange,
  exclude,
  extra,
  className,
  disabled,
}: {
  "aria-label": string;
  value: Currency;
  onChange: (currency: Currency) => void;
  exclude?: ReadonlyArray<Currency>;
  extra?: ReadonlyArray<Currency>;
  className?: string;
  disabled?: boolean;
}) => (
  <InlineSelect
    aria-label={ariaLabel}
    className={className}
    disabled={disabled}
    {...useCurrencyPicker({ value, onChange, exclude, extra })}
  />
);

export default CurrencySelect;
