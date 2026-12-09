import { InlineSelect } from "@/components/Select";
import { LedgerCategory } from "@/types/ledger";
import { Currency } from "@/types/user";
import { useCurrencyPicker } from "@/hooks/useCurrencyPicker";
import { BudgetDrafts, budgetFieldError, budgetFieldValue } from "@/utils/ledgerCategories";

/**
 * One category's monthly budget in one currency: a right-aligned amount with a currency
 * picker beside it, or a fixed currency label when no onCurrencyChange is given.
 */
export const BudgetField = ({
  category,
  currency,
  drafts,
  onChange,
  onCurrencyChange,
  onBlur,
  label,
  exclude,
  extra,
}: {
  category: LedgerCategory;
  currency: Currency;
  drafts: BudgetDrafts;
  /** The amount field's accessible name; defaults to "Monthly budget for <name>". */
  label?: string;
  /** Codes the currency picker doesn't offer (ones already budgeted). */
  exclude?: ReadonlyArray<Currency>;
  /** Codes it offers besides the person's own (the log's currency). */
  extra?: ReadonlyArray<Currency>;
  onChange: (raw: string) => void;
  /** When the amount field is left (e.g. to save it). */
  onBlur?: () => void;
  onCurrencyChange?: (currency: Currency) => void;
}) => {
  const picker = useCurrencyPicker({
    value: currency,
    onChange: (c) => onCurrencyChange?.(c),
    exclude,
    extra,
  });
  const value = budgetFieldValue(drafts, category, currency);
  const error = budgetFieldError(value);
  return (
    <span className="BudgetField">
      <input
        className="LineInput BudgetField__amount"
        aria-label={label ?? `Monthly budget for ${category.name}`}
        aria-invalid={!!error}
        inputMode="decimal"
        autoComplete="off"
        placeholder="no budget"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
      />
      {onCurrencyChange ? (
        <InlineSelect
          className="BudgetField__currency"
          aria-label={`Budget currency for ${category.name}`}
          {...picker}
        />
      ) : (
        <span className="BudgetField__unit keep-case">{currency}</span>
      )}
      {error && <small className="BudgetField__error">{error}</small>}
    </span>
  );
};

export default BudgetField;
