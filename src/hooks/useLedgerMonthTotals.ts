import { useEffect, useMemo, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/config/firebase-config";
import { CurrencyAmounts } from "@/types/ledger";
import { reportError } from "@/utils/reportError";

/** What Home needs from a month summary: the totals and how they split by category. */
export type LedgerMonthSummary = {
  totals: CurrencyAmounts;
  byCategory: Record<string, CurrencyAmounts>;
};

/**
 * One month's summary for several ledgers, from their derived month documents: one small
 * document read per ledger instead of loading every entry. Missing summary = nothing
 * spent (empty totals); null = it couldn't be read; absent = still loading.
 */
export const useLedgerMonthSummaries = (ledgerIds: ReadonlyArray<string>, month: string) => {
  const [summaries, setSummaries] = useState<Record<string, LedgerMonthSummary | null>>({});
  const key = ledgerIds.join(",");

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    void Promise.all(
      key.split(",").map(async (id) => {
        try {
          const snap = await getDoc(doc(db, "ledgers", id, "months", month));
          const data = snap.exists() ? snap.data() : {};
          return [
            id,
            {
              totals: (data.totals as CurrencyAmounts) ?? {},
              byCategory: (data.byCategory as Record<string, CurrencyAmounts>) ?? {},
            },
          ] as const;
        } catch (err) {
          // A ledger that was just deleted can still be in the list for a moment; its
          // summaries are then unreadable (rules look up the ledger). Not an error.
          if ((err as { code?: string })?.code !== "permission-denied") {
            reportError(err, {
              feature: "dashboard",
              action: "load_month_totals",
              level: "warning",
              extra: { month },
            });
          }
          return [id, null] as const;
        }
      }),
    ).then((pairs) => {
      if (!cancelled) setSummaries(Object.fromEntries(pairs));
    });
    return () => {
      cancelled = true;
    };
  }, [key, month]);

  return summaries;
};

/** Just the totals of useLedgerMonthSummaries. */
export const useLedgerMonthTotals = (ledgerIds: ReadonlyArray<string>, month: string) => {
  const summaries = useLedgerMonthSummaries(ledgerIds, month);
  return useMemo(
    () =>
      Object.fromEntries(
        Object.entries(summaries).map(([id, s]) => [id, s ? s.totals : null]),
      ) as Record<string, CurrencyAmounts | null>,
    [summaries],
  );
};
