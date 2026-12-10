import { useEffect } from "react";
import { collection, query, where } from "firebase/firestore";
import { db } from "@/config/firebase-config";
import { LedgerEntry } from "@/types/ledger";
import { useFirebaseCollection } from "./useFirebase";
import { reportError } from "@/utils/reportError";
import { PAYMENT } from "../../functions/src/ledgerAggregate";

/**
 * A log's payments (split costs: loans and paybacks), live, for the balances view. One
 * equality filter, so no composite index; the view sorts them.
 */
export const useLedgerPayments = (ledgerId: string) => {
  const result = useFirebaseCollection<LedgerEntry>({
    queryBuilder: () =>
      query(collection(db, "ledgers", ledgerId, "entries"), where("kind", "==", PAYMENT)),
    dataTransformer: (docs) => docs.map((d) => ({ id: d.id, ...d.data() }) as LedgerEntry),
    dependencies: [ledgerId],
  });

  useEffect(() => {
    if (result.isError)
      reportError(result.error, { feature: "ledger_entry", action: "load_payments" });
  }, [result.isError, result.error]);

  const isLoading = result.isLoading || (!result.isSuccess && !result.isError);
  return { payments: result.data ?? [], isLoading };
};

export default useLedgerPayments;
