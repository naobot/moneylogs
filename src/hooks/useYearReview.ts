import { useEffect, useState } from "react";
import { httpsCallable } from "firebase/functions";

import { auth, functions } from "@/config/firebase-config";
import type { YearReview } from "@/types/yearReview";
import { reportError } from "@/utils/reportError";

type Request = { year: number; asOf?: string };

const getYearReviewCallable = httpsCallable<Request, YearReview>(functions, "getYearReview");

/**
 * One request per account, year (and dev date) at a time, shared by every mount. The
 * account is in the key: after a same-tab switch, the next person mustn't be handed the
 * last one's review still on its way.
 */
const inFlight = new Map<string, Promise<YearReview>>();

const fetchReview = (key: string, request: Request): Promise<YearReview> => {
  const pending = inFlight.get(key);
  if (pending) return pending;
  const call = getYearReviewCallable(request)
    .then((result) => result.data)
    .finally(() => inFlight.delete(key));
  inFlight.set(key, call);
  return call;
};

export type YearReviewState =
  | { status: "loading" }
  | { status: "ready"; review: YearReview }
  | { status: "error" };

/**
 * The signed-in person's year in review for `year`. The server builds it on the first
 * call (a few seconds for a busy year) and caches it, so later calls are quick. `asOf`
 * ("YYYY-MM-DD") stands in for today, honoured by the emulator only (`?review-date=`).
 */
export const useYearReview = (year: number | null, asOf?: string): YearReviewState => {
  const [state, setState] = useState<{ key: string; value: YearReviewState } | null>(null);
  const uid = auth.currentUser?.uid ?? "";
  const key = `${uid}|${year}|${asOf ?? ""}`;

  useEffect(() => {
    if (year == null || !uid) return;
    let cancelled = false;
    fetchReview(key, { year, ...(asOf ? { asOf } : {}) })
      .then((review) => {
        if (!cancelled) setState({ key, value: { status: "ready", review } });
      })
      .catch((error: unknown) => {
        reportError(error, { feature: "year_review", action: "load_year_review" });
        if (!cancelled) setState({ key, value: { status: "error" } });
      });
    return () => {
      cancelled = true;
    };
  }, [year, asOf, key, uid]);

  return state?.key === key ? state.value : { status: "loading" };
};
