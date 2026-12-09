import { FocusEvent, useRef, useState } from "react";

import SectionLabel from "@/components/SectionLabel";
import { InlineSelect } from "@/components/Select";
import { useMaybeCurrentUser } from "@/contexts/currentUserContextObject";
import { useCurrencyPicker } from "@/hooks/useCurrencyPicker";
import { CurrencyAmounts, LedgerCategory } from "@/types/ledger";
import { Currency } from "@/types/user";
import { orderCurrencies } from "@/utils/currency";
import { userCurrencies } from "@/utils/currencySearch";
import { budgetFieldError, newBudgetCurrency, roundBudget } from "@/utils/ledgerCategories";
import { parseAmount } from "@/utils/ledgerEntries";
import { allocationLine, allocationOf, MAX_TOTAL_CURRENCIES } from "@/utils/monthlyBudget";
import { fullMonthName, LastMonthSpent, spentText } from "./lastMonthSpent";
import RemoveButton from "./RemoveButton";

type BudgetTotalProps = {
  /** Saved totals with unsaved changes on top (useCategoryEdits' draftTotals). */
  totals: CurrencyAmounts;
  /** Fields being typed into, by currency. */
  drafts: Record<Currency, string>;
  /** The categories with their budgets, for how much of the total they claim. */
  categories: ReadonlyArray<LedgerCategory>;
  /** What a first total starts in. */
  defaultCurrency: Currency;
  onChange: (currency: Currency, raw: string) => void;
  /** Saves the typed fields (when one is left, or Enter). */
  onCommit: () => void;
  onRemove: (currency: Currency) => void;
  /** Opens the budget helper. */
  onHelper: () => void;
  /**
   * Opened to set this currency's total (the stats page's): its field starts focused,
   * or a new field already in that currency when it has no total yet.
   */
  focusCurrency?: Currency;
  /** Last month's spending, for reference; null until read. */
  lastMonth?: LastMonthSpent | null;
};

/**
 * The month's total budget, at the top of the categories window: expected income, or a
 * cap on spending, per currency. All spending counts against it; category budgets are
 * carved out of it. Saves when a field is left, like the rest of the window.
 */
export const BudgetTotal = ({
  totals,
  drafts,
  categories,
  defaultCurrency,
  onChange,
  onCommit,
  onRemove,
  onHelper,
  focusCurrency,
  lastMonth,
}: BudgetTotalProps) => {
  // Opened on a currency with no total yet: its new field is open and picked.
  const focusIsNew = !!focusCurrency && totals[focusCurrency] === undefined;
  const [pickedCurrency, setPickedCurrency] = useState<Currency | null>(
    focusIsNew ? focusCurrency : null,
  );
  const [anotherOpen, setAnotherOpen] = useState(focusIsNew);

  const user = useMaybeCurrentUser()?.user;
  const set = orderCurrencies(Object.keys(totals).filter((c) => totals[c] !== undefined));
  // Text typed for a currency with no total yet. Its field is never hidden (the drawer
  // stays open, on that currency), so Done can always take you to it; collapsing the
  // drawer discards it.
  const typed = Object.keys(drafts).filter(
    (c) => !set.includes(c) && (drafts[c] ?? "").trim() !== "",
  );
  const typedNew = typed[0];
  // The currency a new total starts in: one with text typed, the picked one, else the log's.
  const room = set.length < MAX_TOTAL_CURRENCIES;
  const newCurrency = room
    ? newBudgetCurrency({
        budgeted: set,
        typed,
        picked: pickedCurrency,
        defaultCurrency,
        mine: userCurrencies(user),
      })
    : undefined;
  const drawerOpen = anotherOpen || !!typedNew;
  // A field with nothing set yet: the only one when there's no total, else behind [+].
  const showNew = !!newCurrency && (set.length === 0 || drawerOpen);
  const rows = showNew ? [...set, newCurrency] : set;

  const valueOf = (currency: Currency) =>
    drafts[currency] ?? (totals[currency] !== undefined ? String(totals[currency]) : "");

  // A new total's amount and its currency picker are one choice: moving between them
  // mustn't save, or the amount would land in the old currency (and the picker vanish
  // with the row) before the switch. The row saves once focus leaves it, on Enter, or
  // on Done. A press on the picker can blur the amount without naming where focus goes
  // (Safari), so it's flagged on pointerdown, which comes before the blur.
  const pickerPressed = useRef(false);
  const leavesRow = (e: FocusEvent<HTMLElement>) => {
    const next = e.relatedTarget;
    return !(next instanceof Node && e.currentTarget.closest(".BudgetTotal__row")?.contains(next));
  };
  const commitNewOnLeave = (e: FocusEvent<HTMLElement>) => {
    if (pickerPressed.current || !leavesRow(e)) return;
    onCommit();
  };

  const pick = (next: Currency) => {
    // Whatever was typed moves with the field to the new currency.
    const typedHere = newCurrency && drafts[newCurrency];
    if (newCurrency && typedHere !== undefined) {
      onChange(newCurrency, "");
      onChange(next, typedHere);
    }
    setPickedCurrency(next);
  };
  const picker = useCurrencyPicker({
    value: newCurrency ?? defaultCurrency,
    onChange: pick,
    exclude: set,
    extra: [defaultCurrency],
  });

  return (
    <section className="BudgetTotal" aria-label="monthly total">
      {/* The heading and the fields stay pinned under the window's header while the
          categories scroll beneath (the whole band, on wide screens). */}
      <div className="BudgetTotal__head">
        <SectionLabel as="h3">monthly total</SectionLabel>
        <ul className="BudgetTotal__rows">
          {rows.map((currency, i) => {
            const isNew = showNew && currency === newCurrency;
            const raw = valueOf(currency);
            const error = budgetFieldError(raw);
            return (
              <li key={isNew ? "new" : currency} className="BudgetTotal__row">
                <span className="CategoryDetail__label">{i === 0 ? "amount" : "also"}</span>
                <span className="BudgetField">
                  <input
                    className="LineInput BudgetField__amount"
                    aria-label={`monthly total in ${currency}`}
                    aria-invalid={!!error}
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="no total"
                    autoFocus={currency === focusCurrency}
                    value={raw}
                    onChange={(e) => onChange(currency, e.target.value)}
                    onFocus={() => (pickerPressed.current = false)}
                    onBlur={isNew ? commitNewOnLeave : onCommit}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") onCommit();
                    }}
                  />
                  {isNew ? (
                    <InlineSelect
                      className="BudgetField__currency"
                      aria-label="monthly total currency"
                      {...picker}
                      onPointerDown={() => (pickerPressed.current = true)}
                      onBlur={(e) => {
                        pickerPressed.current = false;
                        commitNewOnLeave(e);
                      }}
                    />
                  ) : (
                    <span className="BudgetField__unit keep-case">{currency}</span>
                  )}
                  {isNew ? (
                    <span className="RemoveButton RemoveButton--spacer" aria-hidden="true" />
                  ) : (
                    <RemoveButton
                      label={`remove the ${currency} monthly total`}
                      onClick={() => onRemove(currency)}
                    />
                  )}
                  {error && <small className="BudgetField__error">{error}</small>}
                </span>
              </li>
            );
          })}
        </ul>
        {set.length > 0 && room && (
          <button
            type="button"
            className="CategoryDetail__drawerToggle"
            aria-expanded={drawerOpen}
            onClick={() => {
              if (drawerOpen && typedNew) onChange(typedNew, "");
              setAnotherOpen(!drawerOpen);
            }}
          >
            {drawerOpen ? "[− another currency]" : "[+ another currency]"}
          </button>
        )}
      </div>
      <div className="BudgetTotal__aside">
        <div className="BudgetTotal__notes" role="status">
          {set.length === 0 && (
            <p className="CategoryDetail__help">
              Your expected income, or a cap on spending. All spending counts against it.
            </p>
          )}
          {rows.map((currency) => {
            const raw = valueOf(currency);
            if (budgetFieldError(raw)) return null;
            const amount = raw.trim() === "" ? null : roundBudget(parseAmount(raw));
            // A second, empty currency says nothing new.
            if (amount === null && rows.length > 1) return null;
            const allocation = allocationOf(amount ?? 0, categories, currency);
            return (
              <p key={currency} className="CategoryDetail__help keep-case">
                {rows.length > 1 && <strong>{currency}: </strong>}
                {allocationLine({ amount, currency, ...allocation })}
              </p>
            );
          })}
          {lastMonth && (
            <p className="CategoryDetail__help keep-case">
              Spent in {fullMonthName(lastMonth.month)}: {spentText(lastMonth.summary.totals)}.
            </p>
          )}
        </div>
        <p className="CategoryDetail__help">
          Not sure what to set?{" "}
          <button type="button" className="BudgetTotal__helper" onClick={onHelper}>
            Help me set a budget
          </button>
        </p>
      </div>
    </section>
  );
};

export default BudgetTotal;
