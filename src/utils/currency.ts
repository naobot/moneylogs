import { Currency } from "@/types/user";
import { storage } from "@/platform";
import { CURRENCY_LIST } from "./currencyList";

// The common currencies, in display order: pickers offer these, and lists drawn from
// data put them first (orderCurrencies).
export const CURRENCIES: Array<Currency> = [
  "JPY",
  "USD",
  "CAD",
  "KRW",
  "CNY",
  "SGD",
  "EUR",
  "GBP",
  "NTD",
  "AUD",
  "MYR",
];

export const LAST_CURRENCY_KEY = "ML__lastCurrency";

const BY_CODE = new Map(CURRENCY_LIST.map((c) => [c.code, c]));

/** A code anyone can pick: one in CURRENCY_LIST. */
export const isCurrency = (value: unknown): value is Currency =>
  typeof value === "string" && BY_CODE.has(value);

/** The currency's English name ("Japanese Yen"), or the code itself if it's unknown. */
export const currencyName = (code: Currency): string => BY_CODE.get(code)?.name ?? code;

/**
 * Codes in the app's display order: the CURRENCIES ones in their order, then any others
 * alphabetically, each once. For lists drawn from data (the currencies a month used),
 * which can hold any code.
 */
export const orderCurrencies = (codes: Iterable<Currency>): Currency[] => {
  const rank = (c: Currency) => {
    const i = CURRENCIES.indexOf(c);
    return i === -1 ? CURRENCIES.length : i;
  };
  return [...new Set(codes)].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
};

/**
 * Codes by how often they're used, most first; ties in the app's display order. Codes
 * with a count of 0 or less are left out.
 */
export const currenciesByCount = (counts: ReadonlyMap<Currency, number>): Currency[] =>
  orderCurrencies([...counts].filter(([, n]) => n > 0).map(([c]) => c)).sort(
    (a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0),
  );

/** The app-wide fallback when a user has neither a default nor a last-used currency. */
export const FALLBACK_CURRENCY: Currency = "JPY";

/** The currency last picked in a post editor on this device, if it's still a valid one. */
export const readLastCurrency = (): Currency | undefined => {
  const last = storage.get(LAST_CURRENCY_KEY);
  return isCurrency(last) ? last : undefined;
};

type CurrencyChoice = {
  /** The user's explicit default (users.defaultCurrency). */
  defaultCurrency?: unknown;
  /** The last currency picked on this device (ML__lastCurrency). */
  lastCurrency?: unknown;
};

/**
 * Which currency a new social post starts on: what you last used on this device (you're
 * probably still travelling in it), else your default, else the app fallback.
 */
export const pickPostCurrency = ({ defaultCurrency, lastCurrency }: CurrencyChoice): Currency =>
  isCurrency(lastCurrency)
    ? lastCurrency
    : isCurrency(defaultCurrency)
      ? defaultCurrency
      : FALLBACK_CURRENCY;

/**
 * Which currency a new ledger starts on: your explicit default first, since a ledger
 * outlives any one trip, else what you last used, else the app fallback.
 */
export const pickLedgerCurrency = ({ defaultCurrency, lastCurrency }: CurrencyChoice): Currency =>
  isCurrency(defaultCurrency)
    ? defaultCurrency
    : isCurrency(lastCurrency)
      ? lastCurrency
      : FALLBACK_CURRENCY;

/** pickPostCurrency for a user, reading this device's last-used currency. */
export const postStartCurrency = (user?: { defaultCurrency?: Currency }): Currency =>
  pickPostCurrency({ defaultCurrency: user?.defaultCurrency, lastCurrency: readLastCurrency() });

/** pickLedgerCurrency for a user, reading this device's last-used currency. */
export const ledgerStartCurrency = (user?: { defaultCurrency?: Currency }): Currency =>
  pickLedgerCurrency({ defaultCurrency: user?.defaultCurrency, lastCurrency: readLastCurrency() });
