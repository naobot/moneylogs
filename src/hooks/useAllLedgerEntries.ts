import { useEffect } from "react";
import { collection } from "firebase/firestore";
import { db } from "@/config/firebase-config";
import { LedgerEntry } from "@/types/ledger";
import { useFirebaseCollection } from "./useFirebase";
import { reportError } from "@/utils/reportError";

/**
 * Every entry of a ledger, live, for the search view: Firestore can't search text, so the
 * view loads the log once and matches in the browser. One read per entry on opening search
 * (only then: no other view reads all months), then only changes, so an entry edited from
 * the results updates in place.
 */
export const useAllLedgerEntries = (ledgerId: string) => {
  const result = useFirebaseCollection<LedgerEntry>({
    queryBuilder: () => collection(db, "ledgers", ledgerId, "entries"),
    dataTransformer: (docs) => docs.map((d) => ({ id: d.id, ...d.data() }) as LedgerEntry),
    dependencies: [ledgerId],
  });

  useEffect(() => {
    if (result.isError)
      reportError(result.error, { feature: "ledger_entry", action: "load_all_entries" });
  }, [result.isError, result.error]);

  const isLoading = result.isLoading || (!result.isSuccess && !result.isError);
  return { entries: result.data, isLoading, isError: result.isError };
};

export default useAllLedgerEntries;
