import { useEffect, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/config/firebase-config";
import { reportError } from "@/utils/reportError";

/**
 * How many entries a log had in one month, read once from its month document (written by
 * recomputeLedgerMonth): 0 for a month with no document. Undefined while loading, and
 * when it couldn't be read. For a finished month, where a live listener would cost a
 * connection for nothing (the buddy banner's month review).
 */
export const useMonthEntryCount = (ledgerId: string | undefined, month: string | null) => {
  const key = ledgerId && month ? `${ledgerId}/${month}` : null;
  const [result, setResult] = useState<{ key: string; count: number } | null>(null);

  useEffect(() => {
    if (!ledgerId || !month) return;
    let cancelled = false;
    const k = `${ledgerId}/${month}`;
    getDoc(doc(db, "ledgers", ledgerId, "months", month)).then(
      (snap) => {
        if (cancelled) return;
        const count = snap.exists() ? snap.data().entryCount : 0;
        setResult({ key: k, count: typeof count === "number" ? count : 0 });
      },
      (error: unknown) => {
        // A log just deleted or left can still be listed for a moment: not an error.
        if ((error as { code?: string })?.code === "permission-denied") return;
        reportError(error, {
          feature: "budget_buddy",
          action: "load_review_month",
          level: "warning",
        });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [ledgerId, month]);

  return key && result?.key === key ? result.count : undefined;
};
