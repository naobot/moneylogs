import { Group } from "@/types/user";
import { Ledger } from "@/types/ledger";
import { creatorUid } from "@/utils/logOwnership";
import { logVisibility, LogVisibility } from "@/utils/logVisibility";

import type { LogKind } from "./LogActionsModal";

/** Everything LogActionsModal needs to manage one log from a list. */
export type ManageTarget = {
  id: string;
  title: string;
  kind: LogKind;
  creatorUid?: string;
  /** Social logs only: who can see it. */
  visibility?: LogVisibility;
  /** Members' user doc ids, in stored order (for leaving and its handover). */
  memberIds: string[];
};

export const manageTargetForGroup = (group: Group): ManageTarget => ({
  id: group.id,
  title: group.title,
  kind: "social",
  creatorUid: creatorUid(group, "social"),
  visibility: logVisibility(group),
  memberIds: (group.members ?? []).map((ref) => ref.id),
});

export const manageTargetForLedger = (ledger: Ledger): ManageTarget => ({
  id: ledger.id,
  title: ledger.title,
  kind: "financial",
  creatorUid: creatorUid(ledger, "financial"),
  memberIds: (ledger.members ?? []).map((ref) => ref.id),
});
