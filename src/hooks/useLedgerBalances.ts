import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "@/config/firebase-config";
import type { LedgerBalances } from "@/types/ledger";
import { reportError } from "@/utils/reportError";

/**
 * A log's split-costs balances (ledgers/{id}/balances/current, written by the functions
 * in split.ts), live. `balances` is null once loaded when there are none yet.
 */
export const useLedgerBalances = (ledgerId: string | undefined, enabled = true) => {
  const key = ledgerId && enabled ? ledgerId : null;
  // Kept with the log it answers, so switching logs reads as loading, not the old one.
  const [state, setState] = useState<{ key: string; balances: LedgerBalances | null } | null>(null);

  useEffect(() => {
    if (!key) return;
    return onSnapshot(
      doc(db, "ledgers", key, "balances", "current"),
      (snap) => setState({ key, balances: snap.exists() ? (snap.data() as LedgerBalances) : null }),
      (error) => {
        reportError(error, { feature: "ledger", action: "load_balances" });
        setState({ key, balances: null });
      },
    );
  }, [key]);

  const current = state && state.key === key ? state : null;
  return { balances: current?.balances ?? null, isLoading: !!key && !current };
};
