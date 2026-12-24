import TextButton from "@/components/TextButton";
import { useCurrentUser } from "@/contexts";
import { promptYear } from "@/utils/yearReviewWindow";

import { reviewToday } from "./reviewDate";
import { hasOpenedReview } from "./reviewSeen";
import { useOpenReview } from "./useOpenReview";
import { useReviewEligible } from "./useReviewPrompt";
import { YearReviewNotice } from "./YearReviewEntry";

import "./HomeYearReview.scss";

/**
 * The dashboard's way into the year in review, under the buddy's banner, for the pop-up's
 * season (24 Dec to 31 Jan) and to the same people (enough of the year logged): a fresh
 * row until it's opened, then a quiet "your 2026 in review ›" until the season ends. The
 * pop-up asks once; this stays, so × on it never loses the way in. After January the
 * review lives on in each log's stats.
 */
export const HomeYearReview = ({ ledgerIds }: { ledgerIds: ReadonlyArray<string> }) => {
  const { user } = useCurrentUser();
  const year = user ? promptYear(reviewToday(user.timezone)) : null;
  const eligible = useReviewEligible(ledgerIds, year);
  const open = useOpenReview();
  if (!user || year == null || !eligible) return null;

  return hasOpenedReview(user, year) ? (
    <TextButton className="HomeYearReview--seen" onClick={() => open(year, "dashboard")}>
      {`your ${year} in review ›`}
    </TextButton>
  ) : (
    <YearReviewNotice year={year} from="dashboard" />
  );
};

export default HomeYearReview;
