import { useEffect, useMemo, useState } from "react";

import { Currency } from "@/types/user";
import { Ledger, LedgerEntry, LedgerRollup } from "@/types/ledger";
import { currenciesInMonth } from "@/utils/sublogs";

/** Pick the currency to show: an explicit choice if still used, else the most-used one. */
export const useStatsCurrency = (
  ledger: Ledger,
  month: string,
  entries: ReadonlyArray<LedgerEntry>,
  rollups: ReadonlyArray<LedgerRollup>,
) => {
  const [picked, setPicked] = useState<Currency | null>(null);
  const currencies = useMemo(() => currenciesInMonth(entries, rollups), [entries, rollups]);
  // Reset an explicit pick when changing month (the new month may not use it).
  useEffect(() => setPicked(null), [month]);
  const currency: Currency =
    picked && currencies.includes(picked) ? picked : (currencies[0] ?? ledger.defaultCurrency);
  return { currency, currencies, setPicked };
};
