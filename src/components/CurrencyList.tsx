import { useId } from "react";

import { Currency } from "@/types/user";
import { CURRENCIES, currencyName } from "@/utils/currency";
import { findCurrencies } from "@/utils/currencySearch";
import SectionLabel from "./SectionLabel";
import Select from "./Select";

import "./CurrencyList.scss";

type CurrencyListProps = {
  /** The section label ("other currencies"). */
  label: string;
  /** Muted beside the label ("optional"). */
  aside?: string;
  value: ReadonlyArray<Currency>;
  onChange: (currencies: Currency[]) => void;
  /** Codes that can't be added here (the default, chosen above it). */
  exclude?: ReadonlyArray<Currency>;
  hint?: string;
};

/**
 * The currencies someone uses besides their default (#267): a row per currency, code
 * and name on the left, × on the right, then a picker to add another (the common ones
 * listed, any other by search). A draft: the form around it saves the list.
 */
export const CurrencyList = ({
  label,
  aside,
  value,
  onChange,
  exclude = [],
  hint,
}: CurrencyListProps) => {
  const labelId = useId();
  const taken = [...value, ...exclude];
  const shown = value.filter((c) => !exclude.includes(c));

  return (
    <section className="CurrencyList" aria-labelledby={labelId}>
      <SectionLabel as="h3" id={labelId} aside={aside}>
        {label}
      </SectionLabel>
      {shown.length > 0 && (
        <ul className="CurrencyList__rows">
          {shown.map((code) => (
            <li key={code} className="CurrencyList__row">
              <span className="CurrencyList__code keep-case">{code}</span>
              <span className="CurrencyList__name">{currencyName(code)}</span>
              <button
                type="button"
                className="CurrencyList__remove"
                aria-label={`remove ${code}`}
                title={`remove ${code}`}
                onClick={() => onChange(value.filter((c) => c !== code))}
              >
                <span aria-hidden="true">×</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <Select
        label="add a currency"
        className="CurrencyList__add"
        value=""
        placeholder="pick or search…"
        options={CURRENCIES.filter((c) => !taken.includes(c)).map((c) => ({
          value: c,
          label: c,
          detail: currencyName(c),
        }))}
        search={{
          label: "find a currency",
          placeholder: "code or name",
          empty: "no currency matches",
          find: (query) =>
            findCurrencies(query, { exclude: taken }).map((c) => ({
              value: c.code,
              label: c.code,
              detail: c.name,
            })),
        }}
        onChange={(code) => onChange([...value, code])}
        hint={hint}
      />
    </section>
  );
};

export default CurrencyList;
