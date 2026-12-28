import { httpsCallable } from "firebase/functions";
import { functions } from "@/config/firebase-config";

/**
 * Reporting and blocking (functions/src/moderation.ts). Reports go to the /admin queue
 * and the admin's inbox; blocking unfriends and stops the other person reaching you.
 */

export type ReportReason = "spam" | "harassment" | "sexual_violent" | "other";

export type ReportTarget =
  | { targetType: "post"; targetId: string }
  | { targetType: "comment"; targetId: string; commentId: string }
  | { targetType: "profile"; targetId: string }
  /** targetId: the circle's id. */
  | { targetType: "circleMessage"; targetId: string; messageId: string };

export const REPORT_REASONS: ReadonlyArray<{ id: ReportReason; label: string }> = [
  { id: "spam", label: "spam or scam" },
  { id: "harassment", label: "harassment or hate" },
  { id: "sexual_violent", label: "sexual or violent content" },
  { id: "other", label: "something else" },
];

const reportCallable = httpsCallable<
  ReportTarget & { reason: ReportReason; note?: string },
  { ok: boolean }
>(functions, "reportContent");
const blockCallable = httpsCallable<{ otherUserDocId: string }, { blocked: boolean }>(
  functions,
  "blockUser",
);
const unblockCallable = httpsCallable<{ otherUserDocId: string }, { blocked: boolean }>(
  functions,
  "unblockUser",
);

export const reportContent = async (
  target: ReportTarget,
  reason: ReportReason,
  note?: string,
): Promise<void> => {
  await reportCallable({ ...target, reason, ...(note?.trim() ? { note: note.trim() } : {}) });
};

export const blockUser = async (otherUserDocId: string): Promise<void> => {
  await blockCallable({ otherUserDocId });
};

export const unblockUser = async (otherUserDocId: string): Promise<void> => {
  await unblockCallable({ otherUserDocId });
};
