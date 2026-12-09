import SectionLabel from "@/components/SectionLabel";
import { useId, useState } from "react";

import { LedgerCategory } from "@/types/ledger";
import { Currency } from "@/types/user";
import { useMaybeCurrentUser } from "@/contexts/currentUserContextObject";
import { orderCurrencies } from "@/utils/currency";
import { userCurrencies } from "@/utils/currencySearch";
import { BudgetDrafts, budgetDraftKey, newBudgetCurrency } from "@/utils/ledgerCategories";
import BudgetField from "./BudgetField";
import RemoveButton from "./RemoveButton";

type CategoryBudgetProps = {
  category: LedgerCategory;
  /** What a first budget starts in. */
  defaultCurrency: Currency;
  budgetDrafts: BudgetDrafts;
  onBudgetChange: (currency: Currency, raw: string) => void;
  /** Saves this category's typed budget fields (when one is left). */
  onBudgetCommit: () => void;
  /** Removes one budget straight away. */
  onBudgetRemove: (currency: Currency) => void;
  /** "Spent in October: 6,500 JPY.", to set the budget against; null until read. */
  spentLastMonth?: string | null;
};

/**
 * One category's monthly budget section in the Categories window:
 * a line per currency it budgets in (each removable), budgets in further currencies
 * behind [+ mixed currency budget], and the fine print at the end.
 */
export const CategoryBudget = ({
  category,
  defaultCurrency,
  budgetDrafts,
  onBudgetChange,
  onBudgetCommit,
  onBudgetRemove,
  spentLastMonth,
}: CategoryBudgetProps) => {
  const { name } = category;
  const [mixedOpen, setMixedOpen] = useState(false);
  const [pickedCurrency, setPickedCurrency] = useState<Currency | null>(null);
  const mixedId = useId();
  const user = useMaybeCurrentUser()?.user;

  const budgeted = orderCurrencies(
    Object.keys(category.budget ?? {}).filter((c) => category.budget?.[c] !== undefined),
  );
  // Text typed for a currency without a budget. Its field is never hidden (the drawer
  // stays open on that currency, even after going back to the list and returning), so
  // Done can always take you to it; collapsing the drawer discards it.
  const prefix = budgetDraftKey(category.id, "");
  const typed = Object.keys(budgetDrafts)
    .filter((key) => key.startsWith(prefix) && (budgetDrafts[key] ?? "").trim() !== "")
    .map((key) => key.slice(prefix.length))
    .filter((c) => !budgeted.includes(c));
  const typedNew = typed[0];
  // The currency a new budget field starts in.
  const newCurrency = newBudgetCurrency({
    budgeted,
    typed,
    picked: pickedCurrency,
    defaultCurrency,
    mine: userCurrencies(user),
  });
  const drawerOpen = mixedOpen || (budgeted.length > 0 && !!typedNew);

  const newBudgetField = (label: string) => (
    <BudgetField
      category={category}
      currency={newCurrency ?? defaultCurrency}
      drafts={budgetDrafts}
      label={label}
      exclude={budgeted}
      extra={[defaultCurrency]}
      onChange={(raw) => newCurrency && onBudgetChange(newCurrency, raw)}
      onBlur={onBudgetCommit}
      onCurrencyChange={setPickedCurrency}
    />
  );

  return (
    <section className="CategoryDetail__section">
      <SectionLabel as="h3">monthly budget</SectionLabel>
      {budgeted.length === 0 ? (
        <div className="CategoryDetail__field">
          <span className="CategoryDetail__label">amount</span>
          {newBudgetField(`Monthly budget for ${name}`)}
        </div>
      ) : (
        <ul className="CategoryDetail__budgets" aria-label={`${name} budgets`}>
          {budgeted.map((currency) => (
            <li key={currency} className="CategoryDetail__field">
              <span className="CategoryDetail__label">{currency}</span>
              <span className="CategoryDetail__budget">
                <BudgetField
                  category={category}
                  currency={currency}
                  drafts={budgetDrafts}
                  label={`${name} budget in ${currency}`}
                  onChange={(raw) => onBudgetChange(currency, raw)}
                  onBlur={onBudgetCommit}
                />
                <RemoveButton
                  label={`Remove ${name} budget in ${currency}`}
                  onClick={() => onBudgetRemove(currency)}
                />
              </span>
            </li>
          ))}
        </ul>
      )}
      {budgeted.length > 0 && newCurrency && (
        <>
          <button
            type="button"
            className="CategoryDetail__drawerToggle"
            aria-expanded={drawerOpen}
            aria-controls={mixedId}
            onClick={() => {
              if (drawerOpen && typedNew) onBudgetChange(typedNew, "");
              setMixedOpen(!drawerOpen);
            }}
          >
            {drawerOpen ? "[− mixed currency budget]" : "[+ mixed currency budget]"}
          </button>
          {drawerOpen && (
            <div id={mixedId} className="CategoryDetail__field CategoryDetail__drawer">
              <span className="CategoryDetail__label">also</span>
              {newBudgetField(`Monthly budget for ${name} in another currency`)}
            </div>
          )}
        </>
      )}
      <p className="CategoryDetail__help">
        {budgeted.length === 0
          ? "Empty means no budget: spending here isn't tracked against a limit."
          : "Spending is tracked against this each month. Remove it to stop budgeting this category."}
      </p>
      {spentLastMonth && <p className="CategoryDetail__help keep-case">{spentLastMonth}</p>}
    </section>
  );
};

export default CategoryBudget;
