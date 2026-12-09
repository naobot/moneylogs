import { drawerContents } from "./knickknacks/drawer";
import { KnickKnackFind, logFinds } from "./knickknacks/useUnseenFinds";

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
