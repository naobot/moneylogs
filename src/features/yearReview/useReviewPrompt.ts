import { trackedOnly } from "@/utils/trackedLogs";
import { useEffect, useState } from "react";
import { collection, getCountFromServer, query, where } from "firebase/firestore";

import { anyModalOpen } from "@/components/Modal";
import { db } from "@/config/firebase-config";
import { useCurrentUser } from "@/contexts";
import { reportError } from "@/utils/reportError";
import { PROMPT_MIN_ENTRIES, promptYear } from "@/utils/yearReviewWindow";

import { reviewToday } from "./reviewDate";
import { hasBeenPrompted, hasOpenedReview } from "./reviewSeen";

/** Time for the dashboard's own pop-ups (a gift waiting) to claim the screen first. */
const SETTLE_MS = 1500;
/** How often to look again while another sheet is open. */
const RECHECK_MS = 1000;

/** Whether `uid` has at least PROMPT_MIN_ENTRIES own entries in `year` across `ledgerIds`. */
const hasEnoughEntries = async (ledgerIds: ReadonlyArray<string>, uid: string, year: number) => {
  let total = 0;
  for (const id of ledgerIds) {
    const counted = await getCountFromServer(
      query(
        collection(db, "ledgers", id, "entries"),
        where("authorUid", "==", uid),
        where("date", ">=", `${year}-01-01`),
        where("date", "<=", `${year}-12-31`),
      ),
    );
    total += counted.data().count;
    if (total >= PROMPT_MIN_ENTRIES) return true;
  }
  return false;
};

/**
 * The year the dashboard should offer the review for, once it's time: 24 Dec to 31 Jan
 * (local), never answered or opened, with enough of the year logged. It waits for any
 * other sheet (a gift waiting, a reveal) to close first. Null until then, and after.
 */
export const useReviewPrompt = (ledgerIds: ReadonlyArray<string>): number | null => {
  const { user } = useCurrentUser();
  const year = user ? promptYear(reviewToday(user.timezone)) : null;
  const wanted =
    !!user && year != null && !hasBeenPrompted(user, year) && !hasOpenedReview(user, year);
  const uid = user?.userId;
  // Logs the person untracked (utils/trackedLogs) are left out of the review, so of the
  // count that decides whether to offer it too.
  const key = trackedOnly(user, ledgerIds).join(",");
  const [eligible, setEligible] = useState<{ key: string; yes: boolean } | null>(null);
  const [clear, setClear] = useState(false);

  // Counted once per set of logs, only when the pop-up could show at all.
  useEffect(() => {
    if (!wanted || !uid || year == null || eligible?.key === key) return;
    let cancelled = false;
    hasEnoughEntries(key ? key.split(",") : [], uid, year).then(
      (yes) => !cancelled && setEligible({ key, yes }),
      (error: unknown) => {
        if (cancelled) return;
        reportError(error, {
          feature: "year_review",
          action: "count_prompt_entries",
          level: "warning",
        });
        setEligible({ key, yes: false });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [wanted, uid, year, key, eligible?.key]);

  // Then wait for the screen to be free of other sheets.
  const ready = wanted && eligible?.key === key && eligible.yes;
  useEffect(() => {
    if (!ready) return;
    let timer = window.setTimeout(function check() {
      if (anyModalOpen()) timer = window.setTimeout(check, RECHECK_MS);
      else setClear(true);
    }, SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [ready]);

  return ready && clear ? year : null;
};
