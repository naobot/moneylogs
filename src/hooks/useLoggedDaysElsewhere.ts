import { blocksNoSpend } from "../../functions/src/noSpendPlan";
import { fixedCategoryIds } from "../../functions/src/ledgerBudget";
import { useEffect, useMemo, useState } from "react";
import { collection, getDocs, query, where } from "firebase/firestore";
import { useAuthState } from "react-firebase-hooks/auth";
import { auth, db } from "@/config/firebase-config";
import { useGetMyLedgers } from "./useGetMyLedgers";
import { useCurrentUser } from "@/contexts";
import { isTracked } from "@/utils/trackedLogs";
import { reportError } from "@/utils/reportError";

/**
 * The days from `from` to `to` (YYYY-MM-DD, inclusive) on which the signed-in user logged
 * an entry in one of their other financial logs, each with that log's title. A no-spend
 * day is the person's, not the log's: the server refuses one if any of their logs has an
 * entry by them that day, so a log with nothing in it that day shouldn't offer "nothing
 * spent" when another log has something.
 *
 * Logs the person untracked (utils/trackedLogs) don't count, here or on the server.
 *
 * A one-time read per other log, a range on `date` only (the automatic single-field index)
 * with other members' entries dropped here. Entries added elsewhere after it loads are
 * still caught by the server, which names the log.
 */
export const useLoggedDaysElsewhere = ({
  ledgerId,
  from,
  to,
  enabled = true,
}: {
  ledgerId: string;
  from: string;
  to: string;
  enabled?: boolean;
}): { days: ReadonlyMap<string, string>; isLoading: boolean } => {
  const [firebaseUser] = useAuthState(auth);
  const { user } = useCurrentUser();
  const uid = enabled ? firebaseUser?.uid : undefined;
  const { ledgers, isLoading: ledgersLoading } = useGetMyLedgers({ enabled: !!uid });
  const others = useMemo(
    () => (ledgers ?? []).filter((l) => l.id !== ledgerId && !l.deleting && isTracked(user, l.id)),
    [ledgers, ledgerId, user],
  );
  const request = `${uid}|${from}|${to}|${others.map((l) => l.id).join(",")}`;
  const [result, setResult] = useState<{
    request: string;
    days: ReadonlyMap<string, string>;
  } | null>(null);

  useEffect(() => {
    if (!uid || ledgersLoading) return;
    let cancelled = false;
    const forRequest = request;
    const finish = (days: ReadonlyMap<string, string>) => {
      if (!cancelled) setResult({ request: forRequest, days });
    };
    Promise.all(
      others.map(async (ledger) => {
        const snap = await getDocs(
          query(
            collection(db, "ledgers", ledger.id, "entries"),
            where("date", ">=", from),
            where("date", "<=", to),
          ),
        );
        // A fixed cost there (rent) is no spending day, as the server counts it.
        const fixed = fixedCategoryIds(ledger.categories ?? []);
        return snap.docs
          .filter((d) => blocksNoSpend(d.data(), uid, fixed))
          .map((d) => [d.get("date") as string, ledger.title] as const);
      }),
    )
      .then((hits) => {
        const days = new Map<string, string>();
        for (const [day, title] of hits.flat()) if (!days.has(day)) days.set(day, title);
        finish(days);
      })
      .catch((err) => {
        // The server still checks every log; this only decides whether to offer the check.
        reportError(err, { feature: "no_spend_day", action: "check_other_logs", level: "warning" });
        finish(new Map());
      });
    return () => {
      cancelled = true;
    };
    // `request` covers uid, the range and which logs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request, ledgersLoading]);

  const current = result?.request === request;
  return {
    days: current ? result.days : NONE,
    isLoading: !!uid && !current,
  };
};

const NONE: ReadonlyMap<string, string> = new Map();
