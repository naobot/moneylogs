import { personalLedgerId } from "@/utils/personalLedger";
import type { LogKind } from "./LogActionsModal";

/**
 * Who may leave a log, and who takes it over. Mirrors functions/src/leaveLogPlan.ts:
 * any member may leave a shared log except its last member (they delete it instead) and
 * nobody leaves their personal ledger.
 */
export const canLeaveLog = (
  logId: string,
  memberIds: ReadonlyArray<string> | undefined,
  me: { id: string; userId: string } | null | undefined,
): boolean =>
  !!me &&
  !!memberIds?.includes(me.id) &&
  memberIds.some((id) => id !== me.id) &&
  logId !== personalLedgerId(me.userId);

/**
 * The user doc id of the member who becomes creator when the creator leaves: the
 * longest-standing remaining member. Social logs put new members first (joinLog), so
 * that's the last one; ledgers append (joinLedger), so it's the first.
 */
export const leaveSuccessorId = (
  kind: LogKind,
  memberIds: ReadonlyArray<string>,
  myDocId: string,
): string | undefined => {
  const others = memberIds.filter((id) => id !== myDocId);
  return kind === "social" ? others[others.length - 1] : others[0];
};
