import { useEffect, useMemo, useState } from "react";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "@/config/firebase-config";
import { useGetMyLedgers } from "@/hooks/useGetMyLedgers";
import { Ledger, LedgerEntry } from "@/types/ledger";
import { reportError } from "@/utils/reportError";
import { activeSublogs } from "@/utils/sublogs";
import { ShareEntry, sublogShareEntries } from "./shareLines";

type Source = { key: string; ledgerId: string; month: string };

const NONE: ShareEntry[] = [];

/**
 * My entries in this log's live sublogs over `months`, filed under their linked lines,
 * for the daily card (roll-ups don't say who spent what on which day, or what was a
 * fixed cost). Only sublogs I'm in can be read; a log without sublogs runs no query.
 */
export const useSublogShareEntries = ({
  ledger,
  months,
  myUid,
}: {
  ledger: Pick<Ledger, "categories">;
  months: ReadonlyArray<string>;
  myUid: string;
}) => {
  const links = useMemo(() => activeSublogs(ledger.categories ?? []), [ledger.categories]);
  const myLedgers = useGetMyLedgers({ enabled: links.size > 0 });
  // Each linked line's sublog among my logs: id, categories, and the first month counted.
  const sublogs = useMemo(
    () =>
      [...links].flatMap(([categoryId, linkId]) => {
        const child = myLedgers.ledgers.find((l) => l.parentLink?.linkId === linkId);
        return child?.parentLink ? [{ categoryId, child, since: child.parentLink.since }] : [];
      }),
    [links, myLedgers.ledgers],
  );

  const sources: Source[] = useMemo(
    () =>
      sublogs.flatMap(({ child, since }) =>
        months
          .filter((m) => m >= since)
          .map((month) => ({ key: `${child.id}/${month}`, ledgerId: child.id, month })),
      ),
    [sublogs, months],
  );
  const sourcesKey = sources.map((s) => s.key).join(",");

  const [loaded, setLoaded] = useState<{ forKey: string; byKey: Record<string, LedgerEntry[]> }>({
    forKey: "",
    byKey: {},
  });
  const [isError, setIsError] = useState(false);

  useEffect(() => {
    setLoaded({ forKey: sourcesKey, byKey: {} });
    setIsError(false);
    const unsubs = sources.map(({ key, ledgerId, month }) =>
      onSnapshot(
        query(collection(db, "ledgers", ledgerId, "entries"), where("month", "==", month)),
        (snap) => {
          const entries = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as LedgerEntry);
          setLoaded((prev) =>
            prev.forKey === sourcesKey
              ? { forKey: sourcesKey, byKey: { ...prev.byKey, [key]: entries } }
              : prev,
          );
        },
        (error) => {
          reportError(error, { feature: "share_card", action: "load_sublog_entries" });
          setIsError(true);
        },
      ),
    );
    return () => unsubs.forEach((u) => u());
    // sourcesKey stands for sources.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourcesKey]);

  const entries = useMemo(() => {
    if (loaded.forKey !== sourcesKey) return NONE;
    return sublogs.flatMap(({ categoryId, child, since }) =>
      sublogShareEntries({
        entries: months.flatMap((m) => loaded.byKey[`${child.id}/${m}`] ?? []),
        myUid,
        categoryId,
        since,
        sublogCategories: child.categories ?? [],
      }),
    );
  }, [loaded, sourcesKey, sublogs, months, myUid]);

  const isLoading =
    (links.size > 0 && myLedgers.isLoading) ||
    (!isError && (loaded.forKey !== sourcesKey || sources.some((s) => !(s.key in loaded.byKey))));

  return { entries, isLoading, isError: isError || myLedgers.isError };
};
