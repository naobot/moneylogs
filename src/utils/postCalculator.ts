import { Currency } from "@/types/user";
import { CURRENCIES } from "@/utils/currency";

/**
 * The post editor's calculator: sums the amounts written in a post's text for one
 * currency row.
 *
 * Two forms count:
 * - the currency code after the number ("1,200 JPY", "45.50 CAD"), which always works
 *   and is the form lines pulled in from financial logs use;
 * - the currency's symbol ("¥1,200", "$4.50"), but only when no other row on the post
 *   shares that symbol: "$" could be USD, CAD, NTD, AUD or SGD.
 *
 * On a line pulled in from a financial log ("- ramen · food — 1,200 JPY"), only the
 * amount after the em dash counts.
 */

const SYMBOL_PATTERNS: Partial<Record<Currency, { symbol: string; re: RegExp }>> = {
  JPY: { symbol: "¥", re: /-?([¥￥])-?(\d+,)*\d+万?/g },
  CNY: { symbol: "¥", re: /-?([¥￥])-?(\d+,)*\d+万?/g },
  USD: { symbol: "$", re: /-?(\$)-?(\d+,)*\d+(\.\d\d)?/g },
  CAD: { symbol: "$", re: /-?(\$)-?(\d+,)*\d+(\.\d\d)?/g },
  NTD: { symbol: "$", re: /-?(\$)-?(\d+,)*\d+(\.\d\d)?/g },
  AUD: { symbol: "$", re: /-?(\$)-?(\d+,)*\d+(\.\d\d)?/g },
  SGD: { symbol: "$", re: /-?(\$)-?(\d+,)*\d+(\.\d\d)?/g },
  KRW: { symbol: "₩", re: /-?(₩)-?(\d+,)*\d+k?/g },
  EUR: { symbol: "€", re: /-?(€)-?(\d+,)*\d+(\.\d\d)?/g },
  GBP: { symbol: "£", re: /-?(£)-?(\d+,)*\d+(\.\d\d)?/g },
  MYR: { symbol: "RM", re: /-?(\d+,)*\d+(?=\w?RM)/g },
};

// A minus may sit before or after an optional symbol: "-$5 CAD", "$-5 CAD", "-5 CAD".
// The number may start at its decimal point (".50 CAD") and end in a k or 万 multiplier.
const SIGNED_NUMBER = "(-?)[¥￥$₩€£]?(-?)(\\d[\\d,]*(?:\\.\\d+)?|\\.\\d+)(k|万)?";

// The gap before a code stays on one line, so a note starting "ALL DONE" (ALL is the
// Albanian lek) can't claim the amount at the end of the line above.
const GAP = "[ \\t\\u00a0]?";

const codePattern = (currency: Currency) => new RegExp(`${SIGNED_NUMBER}${GAP}${currency}\\b`, "g");

// Common codes outside the picker, for runtimes without Intl.supportedValuesOf
// (older Android WebViews).
const FALLBACK_CODES = [
  "HKD",
  "TWD",
  "NZD",
  "CHF",
  "THB",
  "VND",
  "PHP",
  "IDR",
  "INR",
  "MXN",
  "BRL",
  "SEK",
  "NOK",
  "DKK",
  "MOP",
];

/** Every ISO 4217 code the runtime knows, plus the picker's own (NTD isn't ISO). */
const knownCodes = (): string[] => {
  const intl = Intl as { supportedValuesOf?: (key: "currency") => string[] };
  const iso =
    typeof intl.supportedValuesOf === "function" ? intl.supportedValuesOf("currency") : [];
  return [...new Set([...CURRENCIES, ...iso, ...FALLBACK_CODES])];
};

// Only real currency codes, so an uppercase word ("$5 AND $3") isn't taken for one, but
// every real one, so "$30 HKD" isn't read as a CAD "$30".
const ANY_CODE = `(?:${knownCodes().join("|")})`;

// A line pulled in from a financial log ("- paid $5 · food — 5 CAD") is a list item
// ending in an em dash and its amount. Only that amount counts: the note and category
// before it are labels. Handwritten lines ("coffee 5 CAD · 12 CAD") count in full.
const PULLED_LINE = new RegExp(`^[ \\t]*- .* — (${SIGNED_NUMBER}${GAP}${ANY_CODE})[ \\t]*$`, "gm");

const MULTIPLIERS: Record<string, number> = { k: 1000, 万: 10000 };

/** "1,200" → 1200, "2.5k" → 2500, "-¥5万" → -50000. */
const parseAmount = (raw: string): number => {
  const bare = raw.replaceAll(/[¥￥$₩€£,\s]/g, "");
  const multiplier = MULTIPLIERS[bare.slice(-1)];
  return multiplier ? Number(bare.slice(0, -1)) * multiplier : Number(bare);
};

/** Whether `currency`'s symbol is shared with another currency on the post. */
const symbolIsAmbiguous = (currency: Currency, rowCurrencies: ReadonlyArray<Currency>) => {
  const symbol = SYMBOL_PATTERNS[currency]?.symbol;
  return rowCurrencies.some((c) => c !== currency && SYMBOL_PATTERNS[c]?.symbol === symbol);
};

/**
 * The total written in `text` for `currency`, rounded to 2dp, or undefined when nothing
 * in the text is for that currency.
 */
export const sumAmountsIn = (
  text: string,
  currency: Currency,
  rowCurrencies: ReadonlyArray<Currency> = [currency],
): number | undefined => {
  const found: number[] = [];
  const scanned = text.replace(PULLED_LINE, "$1");

  // Code form first, then blank those matches out so "¥1,200 JPY" isn't counted twice.
  let rest = scanned;
  for (const [, signA, signB, digits, suffix] of scanned.matchAll(codePattern(currency))) {
    const sign = signA || signB ? -1 : 1;
    found.push(sign * parseAmount(`${digits}${suffix ?? ""}`));
  }
  rest = rest.replace(codePattern(currency), " ");
  // Drop every other currency's code-form amounts too, so "$5 CAD" isn't read as USD.
  rest = rest.replace(new RegExp(`${SIGNED_NUMBER}${GAP}${ANY_CODE}\\b`, "g"), " ");

  const symbol = SYMBOL_PATTERNS[currency];
  if (symbol && !symbolIsAmbiguous(currency, rowCurrencies)) {
    for (const match of rest.match(new RegExp(symbol.re.source, "g")) ?? []) {
      found.push(parseAmount(match));
    }
  }

  const valid = found.filter((n) => Number.isFinite(n));
  if (valid.length === 0) return undefined;
  return Math.round(valid.reduce((a, b) => a + b, 0) * 100) / 100;
};

/**
 * The calculator's one press (PR #336 review): every currency's total at once. Each row
 * gets its currency's total, or keeps its amount when the text has none for it. A
 * currency the text names that has no row yet gets one, after the others, when it's
 * unmistakable: the code form ("5 EUR"), or a symbol no other currency uses ("€5").
 * "$5" or "¥500" alone never adds a row: they could be any of several currencies.
 */
export const sumAllAmountsIn = <R extends { currency: Currency; amount: number }>(
  text: string,
  rows: ReadonlyArray<R>,
): { currency: Currency; amount: number }[] => {
  const rowCurrencies = rows.map((r) => r.currency);
  const updated = rows.map((r) => ({
    ...r,
    amount: sumAmountsIn(text, r.currency, rowCurrencies) ?? r.amount,
  }));
  const added = CURRENCIES.filter((c) => !rowCurrencies.includes(c)).flatMap((currency) => {
    // Every currency counts as present here, so a shared symbol never decides it.
    const amount = sumAmountsIn(text, currency, CURRENCIES);
    return amount === undefined ? [] : [{ currency, amount }];
  });
  return [...updated, ...added];
};
