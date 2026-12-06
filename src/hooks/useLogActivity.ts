import { useEffect, useMemo, useRef, useState } from "react";
import { collection, doc, getCountFromServer, query, Timestamp, where } from "firebase/firestore";

import { db } from "@/config/firebase-config";
import { useCurrentUser } from "@/contexts";
import type { Group } from "@/types/user";
import { ActivityTarget, logsToCount } from "@/utils/logActivity";
import { reportError } from "@/utils/reportError";

/** New posts/entries by other people per log id. A log missing from the map shows no badge. */
export type LogActivity = Record<string, number>;

const countQueryFor = (target: ActivityTarget, uid: string) => {
  if (target.kind === "social") {
    const byMember = [
      where("group", "==", doc(db, "log_groups", target.id)),
      where("author", "==", doc(db, "users", target.authorId)),
    ];
    return target.sinceMs === undefined
      ? query(collection(db, "log_posts"), ...byMember)
      : query(
          collection(db, "log_posts"),
          ...byMember,
          where("createdAt", ">", Timestamp.fromMillis(target.sinceMs)),
        );
  }
  return query(
    collection(db, "ledgers", target.id, "entries"),
    where("authorUid", "!=", uid),
    where("createdAt", ">", Timestamp.fromMillis(target.sinceMs)),
  );
};

/** Coming back to the app or tab sooner than this after the last count doesn't recount. */
export const ACTIVITY_RECOUNT_MIN_GAP_MS = 60 * 1000;

/**
 * How much other people have added to each of the user's current logs that they haven't
 * seen: per member for social logs, since they last opened it for ledgers (see
 * utils/logActivity). One aggregation query per social-log member or ledger (about one
 * read each), fetched on mount (Home
 * is re-mounted on every return from a log) and again when the app or tab comes back
 * into view: the phone app resumes on Home without remounting, and a browser tab can sit
 * on it, so counting only on mount missed posts made meanwhile.
 *
 * Failures (missing index on a preview channel, offline, a just-deleted ledger) drop that
 * log from the result instead of failing the page.
 */
export const useLogActivity = ({
  groups,
  ledgers,
}: {
  groups: ReadonlyArray<Group>;
  ledgers: ReadonlyArray<{ id: string }>;
}): { activity: LogActivity; isLoading: boolean } => {
  const { user } = useCurrentUser();
  const docId = user?.id;
  const uid = user?.userId;

  const targets = useMemo(() => logsToCount({ groups, ledgers, user }), [groups, ledgers, user]);
  // Only refetch when the set of logs or their markers actually change, not on every
  // user-doc or groups snapshot.
  const key = targets.length ? JSON.stringify(targets) : "";

  const [state, setState] = useState<{ key: string; activity: LogActivity } | null>(null);
  // Bumped to recount the same logs (see the visibility listener below).
  const [recount, setRecount] = useState(0);
  const lastCountAt = useRef(0);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastCountAt.current < ACTIVITY_RECOUNT_MIN_GAP_MS) return;
      setRecount((n) => n + 1);
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, []);

  useEffect(() => {
    if (!docId || !uid || !key) return;
    let cancelled = false;
    lastCountAt.current = Date.now();
    const pending = JSON.parse(key) as ActivityTarget[];

    void Promise.all(
      pending.map(async (target) => {
        try {
          const snap = await getCountFromServer(countQueryFor(target, uid));
          return [target.id, snap.data().count] as const;
        } catch (err) {
          // permission-denied: a ledger deleted moments ago. Anything else (most often a
          // missing composite index) leaves the activity badge blank, so report it.
          if ((err as { code?: string })?.code !== "permission-denied") {
            reportError(err, {
              feature: "dashboard",
              action: "count_new_activity",
              level: "warning",
            });
          }
          return null;
        }
      }),
    ).then((results) => {
      if (cancelled) return;
      const activity: LogActivity = {};
      for (const result of results) {
        if (result) activity[result[0]] = (activity[result[0]] ?? 0) + result[1];
      }
      setState({ key, activity });
    });

    return () => {
      cancelled = true;
    };
  }, [key, docId, uid, recount]);

  if (!key) return { activity: {}, isLoading: false };
  return {
    activity: state?.key === key ? state.activity : {},
    isLoading: state?.key !== key,
  };
};

export default useLogActivity;
