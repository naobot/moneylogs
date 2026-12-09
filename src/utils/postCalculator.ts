import { Currency } from "@/types/user";
import { CURRENCIES } from "@/utils/currency";
import { CURRENCY_LIST } from "@/utils/currencyList";

/**
 * The post editor's calculator: sums the amounts written in a post's text for one
 * currency row.
 *
 * Two forms count:
 * - the currency code after the number ("1,200 JPY", "45.50 CAD"), which always works
 *   and is the form lines pulled in from financial logs use;
 * - the currency's symbol ("¥1,200", "$4.50"), but only when no other currency in play
 *   shares that symbol: "$" could be USD, CAD, NTD, AUD, SGD, HKD…
 *
 * On a line pulled in from a financial log ("- ramen · food — 1,200 JPY"), only the
 * amount after the em dash counts.
 *
 * Which currencies are "in play" (#267): the post's rows, plus the person's own
 * (users.currencies, `expected` below). Only those get rows, and a bare symbol belongs
 * to one of them when it's the only one using it ("$5" is CAD for someone whose only
 * dollar is CAD).
 */

const SYMBOL_RES: Record<string, RegExp> = {
  "¥": /-?([¥￥])-?(\d+,)*\d+万?/g,
  $: /-?(\$)-?(\d+,)*\d+(\.\d\d)?/g,
  "₩": /-?(₩)-?(\d+,)*\d+k?/g,
  "€": /-?(€)-?(\d+,)*\d+(\.\d\d)?/g,
  "£": /-?(£)-?(\d+,)*\d+(\.\d\d)?/g,
  RM: /-?(\d+,)*\d+(?=\w?RM)/g,
};

// Every dollar and peso that writes "$" (the Philippine peso is ₱), so a "$" is only
// someone's when they have a single one of these.
const DOLLARS = CURRENCY_LIST.filter((c) => /dollar|peso/i.test(c.name) && c.code !== "PHP").map(
  (c) => c.code,
);

const SYMBOL_OF: Record<Currency, string> = {
  JPY: "¥",
  CNY: "¥",
  KRW: "₩",
  KPW: "₩",
  EUR: "€",
  GBP: "£",
  GIP: "£",
  FKP: "£",
  SHP: "£",
  MYR: "RM",
  ...Object.fromEntries(DOLLARS.map((c) => [c, "$"])),
};

/** The symbol a currency is written with, if the calculator reads one for it. */
const symbolOf = (currency: Currency): string | undefined => SYMBOL_OF[currency];

// A minus may sit before or after an optional symbol: "-$5 CAD", "$-5 CAD", "-5 CAD".
// The number may start at its decimal point (".50 CAD") and end in a k or 万 multiplier.
const SIGNED_NUMBER = "(-?)[¥￥$₩€£]?(-?)(\\d[\\d,]*(?:\\.\\d+)?|\\.\\d+)(k|万)?";

// The gap before a code stays on one line, so a note starting "ALL DONE" (ALL is the
// Albanian lek) can't claim the amount at the end of the line above.
const GAP = "[ \\t\\u00a0]?";

// A currency's code, or its ISO code where the app stores another ("5 TWD" is NTD).
const ALIASES = new Map(CURRENCY_LIST.flatMap((c) => (c.alias ? [[c.code, c.alias]] : [])));
const codeAlternatives = (currency: Currency) =>
  [currency, ALIASES.get(currency)].filter(Boolean).join("|");

const codePattern = (currency: Currency) =>
  new RegExp(`${SIGNED_NUMBER}${GAP}(?:${codeAlternatives(currency)})\\b`, "g");

// Codes that are also everyday English words: written in capitals ("$5 ALL", "TOP $3")
// they're far more often words than money, so they only count as codes for someone who
// uses that currency.
const WORD_CODES = new Set(["ALL", "BOB", "CUP", "GEL", "MAD", "MOP", "PEN", "SOS", "TOP", "TRY"]);

const MASTER_CODES = CURRENCY_LIST.flatMap((c) => [c.code, ...(c.alias ? [c.alias] : [])]);

/**
 * The codes that mark an amount as some currency's: every real one, so "$30 HKD" isn't
 * read as a CAD "$30" even by someone who never uses HKD, but word-like codes only when
 * they're in play.
 */
const labelCodes = (inPlay: ReadonlyArray<Currency>) =>
  `(?:${[
    ...new Set([
      ...MASTER_CODES.filter((c) => !WORD_CODES.has(c)),
      ...inPlay.flatMap((c) => [c, ALIASES.get(c)].filter((x): x is string => !!x)),
    ]),
  ].join("|")})`;

// A line pulled in from a financial log ("- paid $5 · food — 5 CAD") is a list item
// ending in an em dash and its amount. Only that amount counts: the note and category
// before it are labels. Handwritten lines ("coffee 5 CAD · 12 CAD") count in full.
const pulledLine = (anyCode: string) =>
  new RegExp(`^[ \\t]*- .* — (${SIGNED_NUMBER}${GAP}${anyCode})[ \\t]*$`, "gm");

const MULTIPLIERS: Record<string, number> = { k: 1000, 万: 10000 };

/** "1,200" → 1200, "2.5k" → 2500, "-¥5万" → -50000. */
const parseAmount = (raw: string): number => {
  const bare = raw.replaceAll(/[¥￥$₩€£,\s]/g, "");
  const multiplier = MULTIPLIERS[bare.slice(-1)];
  return multiplier ? Number(bare.slice(0, -1)) * multiplier : Number(bare);
};

/** Whether `currency`'s symbol is shared with another currency in play. */
const symbolIsAmbiguous = (currency: Currency, inPlay: ReadonlyArray<Currency>) => {
  const symbol = symbolOf(currency);
  return inPlay.some((c) => c !== currency && symbolOf(c) === symbol);
};

/**
 * The total written in `text` for `currency`, rounded to 2dp, or undefined when nothing
 * in the text is for that currency.
 */
export const sumAmountsIn = (
  text: string,
  currency: Currency,
  /**
   * The currencies a bare symbol could be: the post's rows, and for a row being added,
   * yours too. A symbol shared within these counts for none of them.
   */
  inPlay: ReadonlyArray<Currency> = [currency],
  /** Your currencies (users.currencies): word-like codes among them count as codes. */
  expected: ReadonlyArray<Currency> = [],
): number | undefined => {
  const found: number[] = [];
  const anyCode = labelCodes([...inPlay, ...expected]);
  const scanned = text.replace(pulledLine(anyCode), "$1");

  // Code form first, then blank those matches out so "¥1,200 JPY" isn't counted twice.
  let rest = scanned;
  for (const [, signA, signB, digits, suffix] of scanned.matchAll(codePattern(currency))) {
    const sign = signA || signB ? -1 : 1;
    found.push(sign * parseAmount(`${digits}${suffix ?? ""}`));
  }
  rest = rest.replace(codePattern(currency), " ");
  // Drop every other currency's code-form amounts too, so "$5 CAD" isn't read as USD.
  rest = rest.replace(new RegExp(`${SIGNED_NUMBER}${GAP}${anyCode}\\b`, "g"), " ");

  const symbol = symbolOf(currency);
  if (symbol && !symbolIsAmbiguous(currency, inPlay)) {
    for (const match of rest.match(new RegExp(SYMBOL_RES[symbol].source, "g")) ?? []) {
      found.push(parseAmount(match));
    }
  }

  const valid = found.filter((n) => Number.isFinite(n));
  if (valid.length === 0) return undefined;
  return Math.round(valid.reduce((a, b) => a + b, 0) * 100) / 100;
};

/**
 * The calculator's one press (PR #336 review): every currency's total at once. Each row
 * gets its currency's total, or keeps its amount when the text has none for it. One of
 * your currencies (`expected`, users.currencies) that the text names and has no row yet
 * gets one, after the others, when it's unmistakable: the code form ("5 EUR"), or a
 * symbol no other currency in play uses ("€5", or "$5" when your only dollar is CAD).
 * A currency you don't use never adds a row, whatever the text says.
 */
export const sumAllAmountsIn = <R extends { currency: Currency; amount: number }>(
  text: string,
  rows: ReadonlyArray<R>,
  expected: ReadonlyArray<Currency> = CURRENCIES,
): { currency: Currency; amount: number }[] => {
  const rowCurrencies = rows.map((r) => r.currency);
  const updated = rows.map((r) => ({
    ...r,
    amount: sumAmountsIn(text, r.currency, rowCurrencies, expected) ?? r.amount,
  }));
  const inPlay = [...new Set([...rowCurrencies, ...expected])];
  const added = expected
    .filter((c) => !rowCurrencies.includes(c))
    .flatMap((currency) => {
      const amount = sumAmountsIn(text, currency, inPlay, expected);
      return amount === undefined ? [] : [{ currency, amount }];
    });
  return [...updated, ...added];
};
