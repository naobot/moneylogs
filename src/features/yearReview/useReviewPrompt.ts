import { trackedOnly } from "@/utils/trackedLogs";
import { useEffect, useState } from "react";
import { collection, getCountFromServer, query, where } from "firebase/firestore";

import { anyModalOpen } from "@/components/Modal";
import { db } from "@/config/firebase-config";
import { useCurrentUser } from "@/contexts";
import { reportError } from "@/utils/reportError";
import { PROMPT_MIN_ENTRIES, promptYear } from "@/utils/yearReviewWindow";

import { reviewToday } from "./reviewDate";
import { storage } from "@/platform";

import { countedLogs, sessionCounts, shortCountKey } from "./reviewCounts";

import {
  hasBeenPrompted,
  hasOpenedReview,
  isKnownEligible,
  markReviewEligible,
} from "./reviewSeen";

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

/** The logs a count key names (its last part). */
const idsOf = (key: string): string[] => {
  const ids = key.split("|")[2];
  return ids ? ids.split(",") : [];
};

/** Forgets the session's counts (tests). */
export const resetReviewCounts = () => sessionCounts.clear();

/**
 * Whether the person logged enough of `year` (PROMPT_MIN_ENTRIES of their own entries, in
 * their tracked logs among `ledgerIds`) for the dashboard to offer its review. Null while
 * counting, and when not `enabled`.
 *
 * Counting costs a count query per log (at most MAX_COUNTED_LOGS, the personal log first,
 * stopping at enough), so it's skipped whenever
 * the answer is already known: the review was opened (they've found it), a count said
 * yes before (users.yearReview.{year}.eligibleAt, written on the first yes), or one said
 * no on this device today and nothing's been logged here since (forgetShortCount). So a
 * person is counted about once, not on every visit.
 */
export const useReviewEligible = (
  ledgerIds: ReadonlyArray<string>,
  year: number | null,
  enabled = true,
): boolean | null => {
  const { user } = useCurrentUser();
  const uid = user?.userId;
  const userDocId = user?.id;
  const known =
    year != null && (hasOpenedReview(user, year) || isKnownEligible(user, year)) ? true : null;
  const today = user ? reviewToday(user.timezone) : "";
  const shortToday =
    known == null &&
    !!userDocId &&
    year != null &&
    storage.get(shortCountKey(userDocId, year)) === today;
  // Logs the person untracked (utils/trackedLogs) are left out of the review, so of the
  // count that decides whether to offer it too.
  // Keyed by user doc first, so logging an entry can forget it (forgetShortCount).
  const logs = countedLogs(trackedOnly(user, ledgerIds), user?.personalLedgerId);
  const key = `${userDocId}|${year}|${logs.join(",")}`;
  const [result, setResult] = useState<{ key: string; yes: boolean } | null>(null);
  const wanted = enabled && !!uid && year != null;
  const needsCount = wanted && known == null && !shortToday;

  useEffect(() => {
    if (!needsCount || !uid || !userDocId || year == null || result?.key === key) return;
    let cancelled = false;
    let pending = sessionCounts.get(key);
    if (!pending) {
      pending = hasEnoughEntries(idsOf(key), uid, year).then(
        (yes) => {
          if (yes) void markReviewEligible(userDocId, year);
          else storage.set(shortCountKey(userDocId, year), today);
          return yes;
        },
        (error: unknown) => {
          reportError(error, {
            feature: "year_review",
            action: "count_prompt_entries",
            level: "warning",
          });
          sessionCounts.delete(key);
          return false;
        },
      );
      sessionCounts.set(key, pending);
    }
    void pending.then((yes) => !cancelled && setResult({ key, yes }));
    return () => {
      cancelled = true;
    };
  }, [needsCount, uid, userDocId, year, key, result?.key, today]);

  if (!wanted) return null;
  if (known != null) return known;
  if (result?.key === key) return result.yes;
  return shortToday ? false : null;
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
