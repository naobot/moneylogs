/**
 * Pure rules for reporting content and blocking people (moderation.ts), kept free of the
 * SDK so root Vitest can test them. App Store guideline 1.2: anyone can report a post,
 * comment or profile, and block a person, who then can't reach them.
 */

export const REPORT_REASONS = ["spam", "harassment", "sexual_violent", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORT_TARGETS = ["post", "comment", "profile"] as const;
export type ReportTarget = (typeof REPORT_TARGETS)[number];

export const NOTE_MAX = 500;
/** Reports one person can file in a day. */
export const REPORTS_PER_DAY = 20;

const DOC_ID = /^[A-Za-z0-9_-]{1,128}$/;

export type ReportRequest = {
  targetType: ReportTarget;
  /** profile: the user doc id; post: the post id; comment: the post id + commentId. */
  targetId: string;
  commentId?: string;
  reason: ReportReason;
  note?: string;
};

/** A report from the client, or null if malformed. */
export const parseReportRequest = (data: unknown): ReportRequest | null => {
  if (!data || typeof data !== "object") return null;
  const { targetType, targetId, commentId, reason, note } = data as Record<string, unknown>;
  if (!REPORT_TARGETS.includes(targetType as ReportTarget)) return null;
  if (typeof targetId !== "string" || !DOC_ID.test(targetId)) return null;
  if (!REPORT_REASONS.includes(reason as ReportReason)) return null;
  if (targetType === "comment") {
    if (typeof commentId !== "string" || !DOC_ID.test(commentId)) return null;
  } else if (commentId !== undefined) {
    return null;
  }
  if (note !== undefined && typeof note !== "string") return null;
  const trimmed = typeof note === "string" ? note.trim().slice(0, NOTE_MAX) : "";
  return {
    targetType: targetType as ReportTarget,
    targetId,
    ...(targetType === "comment" ? { commentId: commentId as string } : {}),
    reason: reason as ReportReason,
    ...(trimmed ? { note: trimmed } : {}),
  };
};

/** The Firestore path a report points at. */
export const reportTargetPath = (
  req: Pick<ReportRequest, "targetType" | "targetId" | "commentId">,
) =>
  req.targetType === "profile"
    ? `users/${req.targetId}`
    : req.targetType === "post"
      ? `log_posts/${req.targetId}`
      : `log_posts/${req.targetId}/comments/${req.commentId}`;

/** `{ otherUserDocId }` for block / unblock, or null if malformed. */
export const parseBlockRequest = (data: unknown): { otherUserDocId: string } | null => {
  if (!data || typeof data !== "object") return null;
  const { otherUserDocId } = data as Record<string, unknown>;
  if (typeof otherUserDocId !== "string" || !DOC_ID.test(otherUserDocId)) return null;
  return { otherUserDocId };
};

/** Recipients minus anyone who has blocked the actor. */
export const withoutBlockers = (
  recipients: readonly string[],
  actorId: string,
  blockersOfActor: ReadonlySet<string>,
): string[] => recipients.filter((id) => id !== actorId && !blockersOfActor.has(id));

export const REASON_LABELS: Record<ReportReason, string> = {
  spam: "spam",
  harassment: "harassment or hate",
  sexual_violent: "sexual or violent content",
  other: "something else",
};

/** The admin's email: what was reported and why, never the content or who. */
export const reportEmail = (
  report: { id: string; targetType: ReportTarget; reason: ReportReason },
  appUrl: string,
) => {
  const link = `${appUrl}/admin#reports`;
  const what = `${report.targetType} reported for ${REASON_LABELS[report.reason]}`;
  return {
    subject: `moneylogs: ${what}`,
    text: `A ${what}.\n\nReview it within 24 hours: ${link}\n\nReport ${report.id}`,
    html: `<p>A ${what}.</p><p><a href="${link}">Review it within 24 hours</a></p><p style="color:#888">Report ${report.id}</p>`,
  };
};

/** The admin queue's short preview of reported text. */
export const EXCERPT_MAX = 300;
export const excerpt = (text: unknown): string => {
  if (typeof text !== "string") return "";
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > EXCERPT_MAX ? `${flat.slice(0, EXCERPT_MAX)}…` : flat;
};

export type ResolveAction = "dismiss" | "delete_content";

/** `{ reportId, action }` for adminResolveReport, or null if malformed. */
export const parseResolveRequest = (
  data: unknown,
): { reportId: string; action: ResolveAction } | null => {
  if (!data || typeof data !== "object") return null;
  const { reportId, action } = data as Record<string, unknown>;
  if (typeof reportId !== "string" || !DOC_ID.test(reportId)) return null;
  if (action !== "dismiss" && action !== "delete_content") return null;
  return { reportId, action };
};

/**
 * A moderation delete keeps a copy in removed_content for this long (a TTL policy on
 * expireAt then deletes it), so a mistaken delete can be restored from /admin.
 */
export const REMOVED_KEEP_DAYS = 30;
export const removedExpireAtMs = (nowMs: number): number =>
  nowMs + REMOVED_KEEP_DAYS * 24 * 60 * 60 * 1000;

/**
 * A removed_content copy holds every document of what was deleted in one doc, under
 * Firestore's 1 MiB limit with room to spare. Measured roughly, as JSON.
 */
export const REMOVED_COPY_MAX_BYTES = 900_000;

/** Paths in the order to write them back: parents before what's under them. */
export const restoreOrder = <T extends { path: string }>(docs: readonly T[]): T[] =>
  [...docs].sort((a, b) => a.path.split("/").length - b.path.split("/").length);

/** `{ removedId }` for adminRestoreRemoved, or null if malformed. */
export const parseRestoreRequest = (data: unknown): { removedId: string } | null => {
  const removedId = (data as { removedId?: unknown } | null)?.removedId;
  return typeof removedId === "string" && DOC_ID.test(removedId) ? { removedId } : null;
};
