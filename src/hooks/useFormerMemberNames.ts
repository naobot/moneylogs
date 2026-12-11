import { useEffect, useMemo, useState } from "react";
import { collection, getDocs, limit, query, where } from "firebase/firestore";
import { db } from "@/config/firebase-config";
import { reportError } from "@/utils/reportError";

/**
 * Names for members who left a log but still have a balance in it (split costs): the
 * name on an entry they logged there, read once each. Uids only, so nothing outside the
 * log is looked up. Absent: still loading. Null: they never logged anything there (or
 * the read failed), so there's no name to show.
 */
export const useFormerMemberNames = (ledgerId: string, uids: ReadonlyArray<string>) => {
  const key = useMemo(() => [...new Set(uids)].sort().join("|"), [uids]);
  const [names, setNames] = useState<ReadonlyMap<string, string | null>>(() => new Map());

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    const entries = collection(db, "ledgers", ledgerId, "entries");
    void Promise.all(
      key.split("|").map(async (uid) => {
        const snap = await getDocs(query(entries, where("authorUid", "==", uid), limit(1)));
        const name = snap.docs[0]?.get("authorName");
        return [uid, typeof name === "string" && name ? name : null] as const;
      }),
    )
      .then((found) => {
        if (!cancelled) setNames(new Map(found));
      })
      .catch((error) => {
        reportError(error, { feature: "ledger", action: "load_former_names" });
        // Done looking: they read as "someone who left" rather than loading forever.
        if (!cancelled) setNames(new Map(key.split("|").map((uid) => [uid, null])));
      });
    return () => {
      cancelled = true;
    };
  }, [ledgerId, key]);

  return names;
};

export default useFormerMemberNames;
