/**
 * Pure helpers for the leaveLog callable. Dependency-free so they can be unit tested
 * from the root Vitest run.
 *
 * Policy: any member of a shared log may leave it. Their posts, comments and entries stay
 * under their name (they still have an account); their reactions and comment
 * subscriptions go. If they created it, creatorship passes to the longest-standing
 * remaining member. The last member can't leave (they delete the log instead), and
 * nobody leaves their personal ledger.
 */

import { planLedgerExit } from "./deleteAccountPlan";
import { parseDeleteLogRequest, userFieldsToDelete, type LogKind } from "./deleteLogPlan";

export type LeaveLogRequest = { kind: LogKind; id: string };

/** Validate untrusted callable input (same shape as deleteLog's). */
export const parseLeaveLogRequest = (data: unknown): LeaveLogRequest | null =>
  parseDeleteLogRequest(data);

/** The personal ledger's id (src/utils/personalLedger.ts). */
export const personalLedgerId = (uid: string) => `personal-${uid}`;

type Ref = { id?: unknown } | null | undefined;

const refIdOf = (ref: Ref): string | undefined =>
  ref && typeof ref.id === "string" && ref.id ? ref.id : undefined;

export type LeaveRefusal = { action: "not_member" } | { action: "last_member" };

export type SocialLeavePlan<R> =
  | LeaveRefusal
  | {
      action: "leave";
      members: R[];
      /** User doc id of the member who becomes creator, when the leaver created it. */
      newCreatorDocId?: string;
    };

/**
 * Leaving a social log. `joinLog` puts new members first, so the longest-standing
 * remaining member is the last one in `members`. Logs from before `createdBy` was
 * recorded have no creator and stay that way.
 */
export const planLeaveSocial = <R extends Ref>(
  data: { members?: ReadonlyArray<R>; createdBy?: unknown },
  uid: string,
  myDocId: string,
): SocialLeavePlan<R> => {
  const members = data.members ?? [];
  if (!members.some((ref) => refIdOf(ref) === myDocId)) return { action: "not_member" };
  const kept = members.filter((ref) => {
    const id = refIdOf(ref);
    return !!id && id !== myDocId;
  });
  if (kept.length === 0) return { action: "last_member" };
  return {
    action: "leave",
    members: kept,
    ...(data.createdBy === uid ? { newCreatorDocId: refIdOf(kept[kept.length - 1]) } : {}),
  };
};

export type LedgerLeavePlan<R> =
  | LeaveRefusal
  | { action: "personal" }
  | { action: "leave"; members: R[]; memberUids: string[]; createdBy?: string };

/**
 * Leaving a financial ledger. `joinLedger` appends, so the longest-standing remaining
 * member is `memberUids[0]` after the leaver is removed. When the creator leaves (named
 * in `createdBy`, or implied as `memberUids[0]` on older ledgers) the successor is
 * recorded explicitly.
 */
export const planLeaveLedger = <R extends Ref>(
  ledgerId: string,
  data: { members?: ReadonlyArray<R>; memberUids?: ReadonlyArray<unknown>; createdBy?: unknown },
  uid: string,
  myDocId: string,
): LedgerLeavePlan<R> => {
  if (ledgerId === personalLedgerId(uid)) return { action: "personal" };
  const exit = planLedgerExit(data, uid, new Set([myDocId]));
  if (exit.action === "skip") return { action: "not_member" };
  if (exit.action === "purge") return { action: "last_member" };
  const implicitCreator =
    (typeof data.createdBy !== "string" || !data.createdBy) && data.memberUids?.[0] === uid;
  return {
    action: "leave",
    members: exit.members,
    memberUids: exit.memberUids,
    ...(exit.createdBy || implicitCreator ? { createdBy: exit.memberUids[0] } : {}),
  };
};

/** Field paths to delete from the leaver's user doc: what deleting the log would clear. */
export const leaverUserFields = (
  kind: LogKind,
  logId: string,
  postIds: ReadonlyArray<string>,
): string[] => [
  ...userFieldsToDelete(logId, postIds),
  ...(kind === "financial" ? [`tutorials.ledgerTours.${logId}`] : []),
];

/** Doc id bounds for the leaver's month reviews of a ledger (`{ledgerId}_{YYYY-MM}`). */
export const monthReviewIdRange = (ledgerId: string): [string, string] => [
  `${ledgerId}_`,
  `${ledgerId}_`,
];
