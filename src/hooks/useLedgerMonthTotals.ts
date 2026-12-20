import { useEffect, useMemo, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/config/firebase-config";
import { CurrencyAmounts } from "@/types/ledger";
import { reportError } from "@/utils/reportError";

/** What Home needs from a month summary: the totals and how they split by category. */
export type LedgerMonthSummary = {
  totals: CurrencyAmounts;
  byCategory: Record<string, CurrencyAmounts>;
  /** One-offs, which budgets leave out (isOneOff). */
  oneOffByCategory?: Record<string, CurrencyAmounts>;
  /** Sublogs' fixed costs, set aside like fixed categories. */
  sublogFixedByCategory?: Record<string, CurrencyAmounts>;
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
              ...(data.oneOffByCategory
                ? { oneOffByCategory: data.oneOffByCategory as Record<string, CurrencyAmounts> }
                : {}),
              ...(data.sublogFixedByCategory
                ? {
                    sublogFixedByCategory: data.sublogFixedByCategory as Record<
                      string,
                      CurrencyAmounts
                    >,
                  }
                : {}),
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

/**
 * Most logs Home reads last month for (useLastMonthSummaries). Past this many, a log's
 * budget fact is left off rather than shown on different terms from its own meter.
 */
export const LAST_MONTH_READ_LIMIT = 20;

// Last month's summaries, kept for the session: a finished month rarely changes, so Home
// reads each one once, not on every visit. Failed reads aren't kept, so they're retried.
const lastMonthCache = new Map<string, LedgerMonthSummary>();
const cacheKey = (ledgerId: string, month: string) => `${ledgerId}/${month}`;

/** Clears the session cache (tests). */
export const clearLastMonthCache = () => lastMonthCache.clear();

/**
 * useLedgerMonthSummaries for last month, for Home's budget facts: at most
 * LAST_MONTH_READ_LIMIT logs (the rest are left out of the result, as unread), each read
 * once a session. Same result shape: absent while loading, null when unreadable.
 */
export const useLastMonthSummaries = (ledgerIds: ReadonlyArray<string>, month: string) => {
  const ids = ledgerIds.slice(0, LAST_MONTH_READ_LIMIT);
  const missing = ids.filter((id) => !lastMonthCache.has(cacheKey(id, month)));
  const fetched = useLedgerMonthSummaries(missing, month);
  useEffect(() => {
    for (const [id, summary] of Object.entries(fetched)) {
      if (summary) lastMonthCache.set(cacheKey(id, month), summary);
    }
  }, [fetched, month]);
  const out: Record<string, LedgerMonthSummary | null> = {};
  for (const id of ids) {
    const cached = lastMonthCache.get(cacheKey(id, month));
    if (cached) out[id] = cached;
    else if (id in fetched) out[id] = fetched[id];
  }
  return out;
};
