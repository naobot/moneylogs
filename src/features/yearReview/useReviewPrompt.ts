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
 * Counts already asked for, by person, year and logs: the dashboard's pop-up and its
 * year-in-review row ask the same question, and it needs asking once a session.
 */
const counted = new Map<string, Promise<boolean>>();

/** Forgets the counts (tests). */
export const resetReviewCounts = () => counted.clear();

/**
 * Whether the person logged enough of `year` (PROMPT_MIN_ENTRIES of their own entries, in
 * their tracked logs among `ledgerIds`) for the dashboard to offer its review. Null while
 * counting, and when not `enabled` (nothing is counted then).
 */
export const useReviewEligible = (
  ledgerIds: ReadonlyArray<string>,
  year: number | null,
  enabled = true,
): boolean | null => {
  const { user } = useCurrentUser();
  const uid = user?.userId;
  // Logs the person untracked (utils/trackedLogs) are left out of the review, so of the
  // count that decides whether to offer it too.
  const key = `${uid}|${year}|${trackedOnly(user, ledgerIds).join(",")}`;
  const [result, setResult] = useState<{ key: string; yes: boolean } | null>(null);
  const wanted = enabled && !!uid && year != null;

  useEffect(() => {
    if (!wanted || !uid || year == null || result?.key === key) return;
    let cancelled = false;
    const ids = key.split("|")[2];
    let pending = counted.get(key);
    if (!pending) {
      pending = hasEnoughEntries(ids ? ids.split(",") : [], uid, year).catch((error: unknown) => {
        reportError(error, {
          feature: "year_review",
          action: "count_prompt_entries",
          level: "warning",
        });
        counted.delete(key);
        return false;
      });
      counted.set(key, pending);
    }
    void pending.then((yes) => !cancelled && setResult({ key, yes }));
    return () => {
      cancelled = true;
    };
  }, [wanted, uid, year, key, result?.key]);

  return wanted && result?.key === key ? result.yes : null;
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
  const eligible = useReviewEligible(ledgerIds, year, wanted);
  const [clear, setClear] = useState(false);

  // Then wait for the screen to be free of other sheets.
  const ready = wanted && eligible === true;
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
