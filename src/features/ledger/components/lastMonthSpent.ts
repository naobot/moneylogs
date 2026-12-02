import dayjs from "@/utils/configuredDayjs";
import { CurrencyAmounts } from "@/types/ledger";
import { Currency } from "@/types/user";
import { formatAmount, formatTotals } from "@/utils/ledgerEntries";
import type { LedgerMonthSummary } from "@/hooks/useLedgerMonthTotals";

/** Last month's spending, shown in the budget editors as a reference. */
export type LastMonthSpent = { month: string; summary: LedgerMonthSummary };

/** "65,200 JPY · 40 CAD", or "nothing" when nothing was spent. */
export const spentText = (amounts: CurrencyAmounts | undefined): string => {
  const spent: CurrencyAmounts = Object.fromEntries(
    Object.entries(amounts ?? {}).filter(([, n]) => (n ?? 0) > 0),
  );
  return Object.keys(spent).length > 0 ? formatTotals(spent) : "nothing";
};

/** Spending in one currency: "65,200 JPY", or "nothing". */
export const spentIn = (amounts: CurrencyAmounts | undefined, currency: Currency): string => {
  const n = amounts?.[currency] ?? 0;
  return n > 0 ? formatAmount(n, currency) : "nothing";
};

/** "November" for "2026-11": a month name in a sentence ("Spent in November: …"). */
export const fullMonthName = (month: string): string => dayjs(`${month}-01`).format("MMMM");

/** "nov" for "2026-11". */
export const shortMonthName = (month: string): string =>
  dayjs(`${month}-01`).format("MMM").toLowerCase();
