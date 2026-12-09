import { InputHTMLAttributes, ReactNode, useState } from "react";
import { Currency } from "@/types/user";
import { useCurrencyPicker } from "@/hooks/useCurrencyPicker";
import { FieldFrame } from "./Field";
import SelectButton from "./SelectButton";

type AmountProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "id" | "className" | "type" | "value" | "onChange"
> & {
  label: ReactNode;
  value: string;
  onChange: (value: string) => void;
  currency: Currency;
  /** Lets the person pick the currency in the prefix cell; without it, the cell is fixed. */
  onCurrencyChange?: (currency: Currency) => void;
  /** Codes the currency picker doesn't offer (ones already on the post). */
  excludeCurrencies?: ReadonlyArray<Currency>;
  /** Codes it offers besides the person's own (the log's currency). */
  extraCurrencies?: ReadonlyArray<Currency>;
  hint?: ReactNode;
  error?: ReactNode;
  className?: string;
};

/** The prefix cell's picker: your currencies, with a search line for any other. */
const CurrencyButton = ({
  anchor,
  disabled,
  ...args
}: Parameters<typeof useCurrencyPicker>[0] & {
  anchor: HTMLElement | null;
  disabled?: boolean;
}) => (
  <SelectButton
    className="Amount__currencyButton"
    aria-label="Currency"
    anchor={anchor}
    disabled={disabled}
    {...useCurrencyPicker(args)}
  />
);

/**
 * An amount (2026-11 audit): a text field (dashed: you type the number) with the
 * currency as a solid prefix cell (`JPY ▾`: you choose it); the number bold,
 * right-aligned, in tabular figures.
 */
const Amount = ({
  label,
  value,
  onChange,
  currency,
  onCurrencyChange,
  excludeCurrencies,
  extraCurrencies,
  hint,
  error,
  disabled,
  className,
  ...input
}: AmountProps) => {
  const [box, setBox] = useState<HTMLSpanElement | null>(null);
  return (
    <FieldFrame label={label} hint={hint} error={error} disabled={disabled} className={className}>
      {({ inputId, describedBy }) => (
        <span ref={setBox} className="Field__box Amount">
          {onCurrencyChange ? (
            <span className="Amount__currency Amount__currency--pick">
              <CurrencyButton
                anchor={box}
                value={currency}
                disabled={disabled}
                onChange={onCurrencyChange}
                exclude={excludeCurrencies}
                extra={extraCurrencies}
              />
            </span>
          ) : (
            <span className="Amount__currency">{currency}</span>
          )}
          <input
            id={inputId}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            className="Field__input Amount__input"
            value={value}
            disabled={disabled}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            onChange={(e) => onChange(e.target.value)}
            {...input}
          />
        </span>
      )}
    </FieldFrame>
  );
};

export default Amount;
