import { useLocation, useNavigate } from "react-router-dom";

import FreshNotice from "@/components/FreshNotice";
import TextButton from "@/components/TextButton";
import { useCurrentUser } from "@/contexts";
import { isReviewOpen } from "@/utils/yearReviewWindow";

import { reviewToday } from "./reviewDate";
import { ReviewLinkState, withReview } from "./reviewLinks";
import { hasOpenedReview } from "./reviewSeen";

/**
 * The way into a year's review from that year's stats, in every financial log, once the
 * year is open (24 Dec on, in the person's zone). Fresh until it's been opened, then a
 * quiet link. The review covers all their logs, not just this one.
 */
export const YearReviewCard = ({ year }: { year: number }) => {
  const { user } = useCurrentUser();
  const location = useLocation();
  const navigate = useNavigate();
  if (!user || !isReviewOpen(year, reviewToday(user.timezone))) return null;

  const open = () =>
    void navigate(
      {
        pathname: location.pathname,
        search: withReview(location.search, year),
        hash: location.hash,
      },
      { state: { reviewFrom: "stats" } satisfies ReviewLinkState },
    );

  return hasOpenedReview(user, year) ? (
    <TextButton className="YearReviewCard YearReviewCard--seen" onClick={open}>
      {`your ${year} in review ›`}
    </TextButton>
  ) : (
    <FreshNotice className="YearReviewCard" onClick={open}>
      <strong>your {year} in review</strong> · every log, your finds, your friends
    </FreshNotice>
  );
};

export default YearReviewCard;
