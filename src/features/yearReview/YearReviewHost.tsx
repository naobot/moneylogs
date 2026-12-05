import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { useCurrentUser } from "@/contexts";
import { isReviewOpen } from "@/utils/yearReviewWindow";

import { reviewToday } from "./reviewDate";
import { reviewFrom, reviewYearIn, withoutReview } from "./reviewLinks";
import YearReviewModal from "./YearReviewModal";

/**
 * Opens the year in review over whatever page asks for it with `?review=2026` (the stats
 * card, the dashboard pop-up, a notification), and takes the param away again on close.
 * A year that isn't open yet for this person (before 24 Dec, in their zone) is dropped
 * from the address without showing anything.
 */
export const YearReviewHost = () => {
  const { user, isLoading } = useCurrentUser();
  const location = useLocation();
  const navigate = useNavigate();
  const year = reviewYearIn(location.search);
  const open = !!user && year != null && isReviewOpen(year, reviewToday(user.timezone));

  const close = () =>
    void navigate(
      { pathname: location.pathname, search: withoutReview(location.search), hash: location.hash },
      { replace: true },
    );

  useEffect(() => {
    if (year != null && !isLoading && !open) close();
    // Only when what's asked for, or who's asking, changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [year, isLoading, open]);

  if (!open || year == null) return null;
  return <YearReviewModal year={year} from={reviewFrom(location.state)} onClose={close} />;
};

export default YearReviewHost;
