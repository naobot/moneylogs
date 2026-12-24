import { useCallback } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import type { YearReviewFrom } from "@/utils/analytics";

import { ReviewLinkState, withReview } from "./reviewLinks";

/** Opens a year's review over the current page (YearReviewHost), saying where from. */
export const useOpenReview = () => {
  const location = useLocation();
  const navigate = useNavigate();
  return useCallback(
    (year: number, from: YearReviewFrom) =>
      void navigate(
        {
          pathname: location.pathname,
          search: withReview(location.search, year),
          hash: location.hash,
        },
        { state: { reviewFrom: from } satisfies ReviewLinkState },
      ),
    [location.pathname, location.search, location.hash, navigate],
  );
};
