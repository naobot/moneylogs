import { useEffect, useMemo, useState } from "react";
import { collection, getDocs, limit, query, where } from "firebase/firestore";
import { db } from "@/config/firebase-config";
import { reportError } from "@/utils/reportError";

/**
 * Names for members who left a log but still have a balance in it (split costs): the
 * name on an entry they logged there, read once each. Uids only, so nothing outside the
 * log is looked up. Absent: still loading, or they never logged anything.
 */
export const useFormerMemberNames = (ledgerId: string, uids: ReadonlyArray<string>) => {
  const key = useMemo(() => [...new Set(uids)].sort().join("|"), [uids]);
  const [names, setNames] = useState<ReadonlyMap<string, string>>(() => new Map());

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    const entries = collection(db, "ledgers", ledgerId, "entries");
    void Promise.all(
      key.split("|").map(async (uid) => {
        const snap = await getDocs(query(entries, where("authorUid", "==", uid), limit(1)));
        const name = snap.docs[0]?.get("authorName");
        return [uid, typeof name === "string" ? name : undefined] as const;
      }),
    )
      .then((found) => {
        if (cancelled) return;
        setNames(
          new Map(found.filter((pair): pair is readonly [string, string] => pair[1] !== undefined)),
        );
      })
      .catch((error) => reportError(error, { feature: "ledger", action: "load_former_names" }));
    return () => {
      cancelled = true;
    };
  }, [ledgerId, key]);

  return names;
};

export default useFormerMemberNames;
