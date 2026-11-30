import { Currency } from "@/types/user";
import { CURRENCIES } from "@/utils/currency";
import Select from "./Select";
import "./CurrencySelect.scss";

const OPTIONS = CURRENCIES.map((c) => ({ value: c, label: c }));

type CurrencySelectProps = {
  /** Kept stable: tests and e2e find the select by it. */
  id: string;
  label: string;
  value: Currency;
  onChange: (currency: Currency) => void;
  disabled?: boolean;
  hint?: string;
};

/**
 * A currency picker over the shared CURRENCIES list: the boxed Select (2026-11 audit),
 * label above, a 44px solid frame with the ▾ cell, the phone's own picker when open.
 */
export const CurrencySelect = ({
  id,
  label,
  value,
  onChange,
  disabled,
  hint,
}: CurrencySelectProps) => (
  <Select
    id={id}
    label={label}
    value={value}
    disabled={disabled}
    hint={hint}
    options={OPTIONS}
    onChange={(c) => onChange(c as Currency)}
    className="CurrencySelect"
  />
);

export default CurrencySelect;
