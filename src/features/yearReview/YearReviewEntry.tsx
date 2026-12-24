import FreshNotice from "@/components/FreshNotice";
import RowButton from "@/components/RowButton";
import { useCurrentUser } from "@/contexts";
import { isReviewOpen } from "@/utils/yearReviewWindow";

import { reviewToday } from "./reviewDate";
import { statsReviewYear } from "./reviewLinks";
import { hasOpenedReview } from "./reviewSeen";
import { useOpenReview } from "./useOpenReview";

type EntryProps = {
  /** The year whose review it opens; null shows nothing. */
  year: number | null;
  from: "stats" | "dashboard";
};

/** The year whose entry can show for this person now, and whether they've opened it. */
const useEntry = (year: number | null) => {
  const { user } = useCurrentUser();
  if (!user || year == null || !isReviewOpen(year, reviewToday(user.timezone))) return null;
  return { year, opened: hasOpenedReview(user, year) };
};

/**
 * The way into a year's review while it's news: a fresh row (the 4px edge, ›) until it's
 * been opened, wherever it shows (every stats view, the dashboard). Then it goes, and
 * YearReviewLink stays as the quiet way back. The review covers all their logs.
 */
export const YearReviewNotice = ({ year, from }: EntryProps) => {
  const entry = useEntry(year);
  const open = useOpenReview();
  if (!entry || entry.opened) return null;
  return (
    <FreshNotice className="YearReviewNotice" onClick={() => open(entry.year, from)}>
      <strong>your {entry.year} in review</strong> · every log, your finds, your friends
    </FreshNotice>
  );
};

/** The quiet way back to a review already opened: a row button among a view's actions. */
export const YearReviewLink = ({ year, from }: EntryProps) => {
  const entry = useEntry(year);
  const open = useOpenReview();
  if (!entry?.opened) return null;
  return <RowButton onClick={() => open(entry.year, from)}>{entry.year} in review</RowButton>;
};

/** The review a stats view of a period ending in `periodYear` offers (statsReviewYear). */
export const useStatsReviewYear = (periodYear: number): number | null => {
  const { user } = useCurrentUser();
  return user ? statsReviewYear(periodYear, reviewToday(user.timezone)) : null;
};

/** Whether YearReviewLink shows anything, for callers laying out an actions row. */
export const useYearReviewLinkShown = (year: number | null): boolean => !!useEntry(year)?.opened;
