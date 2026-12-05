import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { useCurrentUser } from "@/contexts";
import { track } from "@/utils/analytics";

import { ReviewLinkState, withReview } from "./reviewLinks";
import { markReviewPrompted } from "./reviewSeen";
import { useReviewPrompt } from "./useReviewPrompt";
import YearReviewTeaser from "./YearReviewTeaser";

/**
 * The dashboard's year-in-review pop-up (useReviewPrompt says when). Either answer is
 * stored on the user doc (yearReview.{year}.promptedAt), so it's asked once everywhere.
 */
export const YearReviewPrompt = ({ ledgerIds }: { ledgerIds: ReadonlyArray<string> }) => {
  const { user } = useCurrentUser();
  const year = useReviewPrompt(ledgerIds);
  const location = useLocation();
  const navigate = useNavigate();
  // Gone at once on an answer, before the user doc says so.
  const [answered, setAnswered] = useState(false);
  if (year == null || answered || !user) return null;

  const answer = (action: "look" | "close") => {
    setAnswered(true);
    track("year_review_popup", { action });
    void markReviewPrompted(user.id, year);
    if (action === "look") {
      void navigate(
        {
          pathname: location.pathname,
          search: withReview(location.search, year),
          hash: location.hash,
        },
        { state: { reviewFrom: "popup" } satisfies ReviewLinkState },
      );
    }
  };

  return (
    <YearReviewTeaser year={year} onLook={() => answer("look")} onClose={() => answer("close")} />
  );
};

export default YearReviewPrompt;
