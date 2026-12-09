import { CurrencyAmounts } from "@/types/ledger";
import { Currency } from "@/types/user";
import { isCurrency, orderCurrencies } from "@/utils/currency";
import { otherCurrencies } from "@/utils/currencySearch";

type IntroUser = {
  onboardingPending?: boolean;
  defaultCurrency?: Currency;
  currencies?: Currency[];
  tutorials?: { currenciesIntro?: unknown };
};

/**
 * The one-time "every currency" pop-up (#267), for accounts from before the welcome
 * wizard asked for currencies (new ones have `tutorials.currenciesIntro` set at sign-up).
 * Only on Home, so it never stacks on a log's own pop-ups, and only once a default is
 * set, so the default-currency prompt goes first.
 */
export const shouldShowCurrenciesIntro = (
  user: IntroUser | null | undefined,
  pathname: string,
): boolean =>
  !!user &&
  !user.onboardingPending &&
  isCurrency(user.defaultCurrency) &&
  !user.tutorials?.currenciesIntro &&
  pathname === "/dashboard";

/**
 * Which other currencies the pop-up starts with: a list they've already saved, else what
 * their logs show they use (each log's currency and what the recent months were spent
 * in) and what they last picked for a post on this device. Never the default itself.
 */
export const suggestedOtherCurrencies = ({
  user,
  defaultCurrency,
  ledgerCurrencies,
  monthTotals,
  lastCurrency,
}: {
  user: IntroUser;
  defaultCurrency: Currency;
  ledgerCurrencies: ReadonlyArray<unknown>;
  monthTotals: ReadonlyArray<CurrencyAmounts>;
  lastCurrency?: unknown;
}): Currency[] => {
  if (user.currencies) return otherCurrencies(user, defaultCurrency);
  const spent = monthTotals.flatMap((totals) =>
    Object.keys(totals).filter((c) => (totals[c] ?? 0) !== 0),
  );
  return orderCurrencies([...ledgerCurrencies, ...spent, lastCurrency].filter(isCurrency)).filter(
    (c) => c !== defaultCurrency,
  );
};
