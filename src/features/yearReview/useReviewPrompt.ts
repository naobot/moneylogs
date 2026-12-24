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

/**
 * Counts already asked for, by person, year and logs: the dashboard's pop-up and its
 * year-in-review row ask the same question, and it needs asking once a session.
 */
const counted = new Map<string, Promise<boolean>>();

/** Forgets the counts (tests). */
export const resetReviewCounts = () => counted.clear();

/**
 * A count that came out short, kept on the device for the rest of that day: someone
 * under PROMPT_MIN_ENTRIES isn't counted again on every load, only once a day (they may
 * log more in January). A yes is kept on the user doc instead (eligibleAt).
 */
export const notYetKey = (userDocId: string, year: number) =>
  `ML__year_review_short_${userDocId}_${year}`;

/**
 * Whether the person logged enough of `year` (PROMPT_MIN_ENTRIES of their own entries, in
 * their tracked logs among `ledgerIds`) for the dashboard to offer its review. Null while
 * counting, and when not `enabled`.
 *
 * Counting costs a count query per log (stopping at enough), so it's skipped whenever
 * the answer is already known: the review was opened (they've found it), a count said
 * yes before (users.yearReview.{year}.eligibleAt, written on the first yes), or one said
 * no on this device today. So a person is counted about once, not on every visit.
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
    storage.get(notYetKey(userDocId, year)) === today;
  // Logs the person untracked (utils/trackedLogs) are left out of the review, so of the
  // count that decides whether to offer it too.
  const key = `${uid}|${year}|${trackedOnly(user, ledgerIds).join(",")}`;
  const [result, setResult] = useState<{ key: string; yes: boolean } | null>(null);
  const wanted = enabled && !!uid && year != null;
  const needsCount = wanted && known == null && !shortToday;

  useEffect(() => {
    if (!needsCount || !uid || !userDocId || year == null || result?.key === key) return;
    let cancelled = false;
    const ids = key.split("|")[2];
    let pending = counted.get(key);
    if (!pending) {
      pending = hasEnoughEntries(ids ? ids.split(",") : [], uid, year).then(
        (yes) => {
          if (yes) void markReviewEligible(userDocId, year);
          else storage.set(notYetKey(userDocId, year), today);
          return yes;
        },
        (error: unknown) => {
          reportError(error, {
            feature: "year_review",
            action: "count_prompt_entries",
            level: "warning",
          });
          counted.delete(key);
          return false;
        },
      );
      counted.set(key, pending);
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
