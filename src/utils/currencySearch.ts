import { Currency } from "@/types/user";
import { CURRENCIES, isCurrency } from "@/utils/currency";
import { CURRENCY_LIST, CurrencyInfo } from "@/utils/currencyList";

type CurrencyUser = { defaultCurrency?: Currency; currencies?: Currency[] };

/**
 * The currencies someone uses, in their order: their default first, then the rest of
 * users.currencies. Before they've ever set any (accounts from before the list), the
 * common ones, so pickers offer what they always did.
 */
export const userCurrencies = (user?: CurrencyUser | null): Currency[] => {
  const listed = user?.currencies ?? CURRENCIES;
  return [...new Set([user?.defaultCurrency, ...listed])].filter(isCurrency);
};

/** Your currencies besides the default, in your order (what the list editors show). */
export const otherCurrencies = (user: CurrencyUser | null | undefined, defaultCurrency: Currency) =>
  userCurrencies(user).filter((c) => c !== defaultCurrency);

/** users.currencies as the editors save it: the default first, then the others, each once. */
export const currencyListToSave = (
  defaultCurrency: Currency,
  others: ReadonlyArray<Currency>,
): Currency[] => [...new Set([defaultCurrency, ...others])].filter(isCurrency);

/** users.currencies with `code` added at the end, or null if they already use it. */
export const withCurrency = (user: CurrencyUser | null | undefined, code: Currency) => {
  const mine = userCurrencies(user);
  return mine.includes(code) ? null : [...mine, code];
};

/** Lowercase, accents off ("bolívar" → "bolivar"), so typing finds names loosely. */
const fold = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();

const FOLDED = CURRENCY_LIST.map((c) => ({
  info: c,
  code: c.code.toLowerCase(),
  alias: c.alias?.toLowerCase(),
  name: fold(c.name),
}));

/** How well a currency matches: 0 its code, 1 the code's start, 2 a name word's start, 3 inside the name. */
const matchRank = (f: (typeof FOLDED)[number], q: string): number | null => {
  if (f.code === q || f.alias === q) return 0;
  if (f.code.startsWith(q) || f.alias?.startsWith(q)) return 1;
  if (f.name.split(/[\s&-]+/).some((w) => w.startsWith(q)) || f.name.startsWith(q)) return 2;
  if (f.name.includes(q)) return 3;
  return null;
};

export const MAX_FINDS = 30;

/**
 * Currencies matching what's typed, by code ("thb"), ISO alias ("twd") or name ("baht",
 * "taiwan"): best matches first, the person's own before others at the same rank.
 * `exclude` leaves codes out (ones already on the post).
 */
export const findCurrencies = (
  query: string,
  {
    mine = [],
    exclude = [],
  }: { mine?: ReadonlyArray<Currency>; exclude?: ReadonlyArray<Currency> } = {},
): CurrencyInfo[] => {
  const q = fold(query);
  if (!q) return [];
  const own = (code: Currency) => {
    const i = mine.indexOf(code);
    return i === -1 ? mine.length : i;
  };
  return FOLDED.flatMap((f) => {
    if (exclude.includes(f.info.code)) return [];
    const rank = matchRank(f, q);
    return rank === null ? [] : [{ info: f.info, rank }];
  })
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        own(a.info.code) - own(b.info.code) ||
        a.info.code.localeCompare(b.info.code),
    )
    .slice(0, MAX_FINDS)
    .map((m) => m.info);
};
