import type { SelectOption, SelectSearch } from "@/components/SelectButton";
import { useMaybeCurrentUser } from "@/contexts/currentUserContextObject";
import { Currency } from "@/types/user";
import { track } from "@/utils/analytics";
import { isCurrency } from "@/utils/currency";
import { findCurrencies, userCurrencies, withCurrency } from "@/utils/currencySearch";
import { reportError } from "@/utils/reportError";

type CurrencyPickerArgs = {
  value: Currency;
  onChange: (currency: Currency) => void;
  /** Codes not to offer, in the list or the search (ones already on the post). */
  exclude?: ReadonlyArray<Currency>;
  /** Codes to offer besides your own (the log's currency). */
  extra?: ReadonlyArray<Currency>;
  /**
   * Add a currency picked from the search to your own (default). Off where a form saves
   * the list itself (the welcome wizard, /me).
   */
  remember?: boolean;
  /**
   * List your own currencies (default). Off in the welcome wizard, where a new account's
   * "own" are only the common fallback: listing them reads as "these are all there is",
   * so it offers just the value and `extra`, and search for the rest.
   */
  listMine?: boolean;
};

/**
 * What a currency picker offers (#267): your own currencies (users.currencies, default
 * first), then `extra`, and always the current value. Its search line finds any
 * currency; picking one you don't use yet adds it to your own, so it's offered from then
 * on. Spread the result into Select, InlineSelect or SelectButton.
 */
export const useCurrencyPicker = ({
  value,
  onChange,
  exclude = [],
  extra = [],
  remember = true,
  listMine = true,
}: CurrencyPickerArgs): {
  value: Currency;
  options: SelectOption[];
  search: SelectSearch;
  onChange: (currency: string) => void;
} => {
  const user = useMaybeCurrentUser()?.user;
  const mine = userCurrencies(user);

  const offered = [...new Set([...(listMine ? mine : []), ...extra.filter(isCurrency)])].filter(
    (c) => c === value || !exclude.includes(c),
  );
  const options = (offered.includes(value) ? offered : [...offered, value]).map((c) => ({
    value: c,
    label: c,
  }));

  const search: SelectSearch = {
    label: "find a currency",
    placeholder: "code or name",
    empty: "no currency matches",
    find: (query) =>
      findCurrencies(query, { mine, exclude: exclude.filter((c) => c !== value) }).map((c) => ({
        value: c.code,
        label: c.code,
        detail: c.name,
      })),
  };

  const pick = (code: string) => {
    const added = withCurrency(user, code);
    if (remember && user && added) {
      track("add_currency");
      // Loaded on use, so the pickers (shared components) don't load Firebase when imported.
      import("@/hooks/useUserQuery")
        .then(({ updateUserFields }) => updateUserFields(user.id, { currencies: added }))
        .catch((error: unknown) =>
          // The pick itself still stands; it's only not remembered for next time.
          reportError(error, { feature: "currencies", action: "add_currency", toast: false }),
        );
    }
    onChange(code);
  };

  return { value, options, search, onChange: pick };
};
