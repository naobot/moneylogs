import { isArchived } from "@/utils/archivedLogs";
import { trackedOnly } from "@/utils/trackedLogs";
import { drawerContents } from "./knickknacks/drawer";
import { KnickKnackFind, logFinds } from "./knickknacks/useUnseenFinds";

/**
 * The home banner's anchor: achievement notifications and the email digest link to
 * `/dashboard#buddy-news` (functions/src/email/digest.ts spells it out too).
 */
export const BUDDY_ALERTS_ID = "buddy-news";

/**
 * Home looks for a due month review in at most this many logs (one review listener and one
 * read each, on the 1st to 3rd only), so a person with very many logs doesn't open a
 * listener per log.
 */
export const MAX_REVIEW_PROBES = 10;

/**
 * The logs home's banner checks for a due review: the tracked ones (archived ones turned
 * back on included), active ones first, at most MAX_REVIEW_PROBES. The rest still ask on
 * their own pages.
 */
export const homeReviewLogs = <T extends { id: string }>(
  user: Parameters<typeof trackedOnly>[0],
  ledgers: ReadonlyArray<T>,
): T[] => {
  const tracked = trackedOnly(user, ledgers);
  return [
    ...tracked.filter((l) => !isArchived(user, l.id)),
    ...tracked.filter((l) => isArchived(user, l.id)),
  ].slice(0, MAX_REVIEW_PROBES);
};

/** Home shows at most this many month-review cards; the rest wait on their logs' pages. */
export const MAX_REVIEW_ALERTS = 3;

/**
 * The finds the buddy banner offers, oldest first. On home (`ledgerId` null): every find
 * not yet seen, from any log or none, gifts aside (they have their own alerts in the
 * drawer). On a log's page: only the ones that log's buddy found (see logFinds).
 */
export const buddyAlertFinds = (
  unseen: ReadonlyArray<KnickKnackFind>,
  ledgerId: string | null,
): KnickKnackFind[] =>
  ledgerId === null ? drawerContents(unseen).waiting : logFinds(unseen, ledgerId);

export const findAlertText = (count: number): string =>
  `your budget buddy has ${count > 1 ? `${count} things` : "something"} to show you`;
