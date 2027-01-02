import { createHash } from "node:crypto";
import { circlePhotoPath } from "./circlePlan";

/**
 * Pure rules for reporting content and blocking people (moderation.ts), kept free of the
 * SDK so root Vitest can test them. App Store guideline 1.2: anyone can report a post,
 * comment or profile, and block a person, who then can't reach them.
 */

export const REPORT_REASONS = ["spam", "harassment", "sexual_violent", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORT_TARGETS = ["post", "comment", "profile", "circleMessage"] as const;
export type ReportTarget = (typeof REPORT_TARGETS)[number];

export const NOTE_MAX = 500;
/** Reports one person can file in a day. */
export const REPORTS_PER_DAY = 20;

const DOC_ID = /^[A-Za-z0-9_-]{1,128}$/;

export type ReportRequest = {
  targetType: ReportTarget;
  /**
   * profile: the user doc id; post: the post id; comment: the post id + commentId;
   * circleMessage: the circle's id + messageId.
   */
  targetId: string;
  commentId?: string;
  messageId?: string;
  reason: ReportReason;
  note?: string;
};

/** A report from the client, or null if malformed. */
export const parseReportRequest = (data: unknown): ReportRequest | null => {
  if (!data || typeof data !== "object") return null;
  const { targetType, targetId, commentId, messageId, reason, note } = data as Record<
    string,
    unknown
  >;
  if (!REPORT_TARGETS.includes(targetType as ReportTarget)) return null;
  if (typeof targetId !== "string" || !DOC_ID.test(targetId)) return null;
  if (!REPORT_REASONS.includes(reason as ReportReason)) return null;
  if (targetType === "comment") {
    if (typeof commentId !== "string" || !DOC_ID.test(commentId)) return null;
  } else if (commentId !== undefined) {
    return null;
  }
  if (targetType === "circleMessage") {
    if (typeof messageId !== "string" || !DOC_ID.test(messageId)) return null;
  } else if (messageId !== undefined) {
    return null;
  }
  if (note !== undefined && typeof note !== "string") return null;
  const trimmed = typeof note === "string" ? note.trim().slice(0, NOTE_MAX) : "";
  return {
    targetType: targetType as ReportTarget,
    targetId,
    ...(targetType === "comment" ? { commentId: commentId as string } : {}),
    ...(targetType === "circleMessage" ? { messageId: messageId as string } : {}),
    reason: reason as ReportReason,
    ...(trimmed ? { note: trimmed } : {}),
  };
};

/** The Firestore path a report points at. */
export const reportTargetPath = (
  req: Pick<ReportRequest, "targetType" | "targetId" | "commentId" | "messageId">,
) =>
  req.targetType === "profile"
    ? `users/${req.targetId}`
    : req.targetType === "post"
      ? `log_posts/${req.targetId}`
      : req.targetType === "circleMessage"
        ? `circles/${req.targetId}/messages/${req.messageId}`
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

/** A document of what a moderator removed, as kept in removed_content. */
export type CopiedDoc = { path: string; data: Record<string, unknown> };

/** The author's user doc id of a post (`author`) or comment (`authorId`), if any. */
const copiedAuthorId = (data: Record<string, unknown>): string | null => {
  const ref = (data.author ?? data.authorId) as { id?: unknown } | undefined;
  return typeof ref?.id === "string" ? ref.id : null;
};

/**
 * Everyone who wrote something in a removed copy (the post and its comments), so that
 * deleting any of their accounts can find the copy and anonymise their part of it.
 */
export const authorIdsIn = (docs: readonly CopiedDoc[]): string[] => [
  ...new Set(docs.map((d) => copiedAuthorId(d.data)).filter((id): id is string => !!id)),
];

/**
 * A removed copy with the given people anonymised as account deletion does to live
 * content: their name on what they wrote, and their comment subscriptions. Null if
 * nothing of theirs is in it.
 */
export const anonymiseCopiedDocs = (
  docs: readonly CopiedDoc[],
  userDocIds: ReadonlySet<string>,
  deletedName: string,
): CopiedDoc[] | null => {
  let changed = false;
  const out = docs.map((d) => {
    const data = { ...d.data };
    const author = copiedAuthorId(data);
    if (author && userDocIds.has(author) && data.authorName !== deletedName) {
      data.authorName = deletedName;
      changed = true;
    }
    if (Array.isArray(data.commentSubscribers)) {
      const kept = (data.commentSubscribers as { id?: unknown }[]).filter(
        (ref) => !(typeof ref?.id === "string" && userDocIds.has(ref.id)),
      );
      if (kept.length !== data.commentSubscribers.length) {
        data.commentSubscribers = kept;
        changed = true;
      }
    }
    return { path: d.path, data };
  });
  return changed ? out : null;
};

/**
 * Removing a post or comment and keeping its copy happen in one transaction, so the
 * copy is exactly what was removed. Firestore caps a commit's writes; past this many
 * documents (with the copy and a count update) it's refused, and nothing is deleted.
 */
export const REMOVED_MAX_DOCS = 450;

const URL_IN_TEXT = /https?:\/\/[^\s)"'<>\]]+/g;

/**
 * The bucket paths of a log's own images in a post or comment: its processed photos
 * (`images`) and images linked in its text. As src/utils/storageImages.ts reads them,
 * limited to this log's folders.
 */
export const imagePathsIn = (
  data: Record<string, unknown>,
  bucket: string,
  logId: string | null,
): string[] => {
  if (!logId) return [];
  const urls = [
    ...(Array.isArray(data.images) ? data.images.filter((u) => typeof u === "string") : []),
    ...(typeof data.content === "string" ? (data.content.match(URL_IN_TEXT) ?? []) : []),
  ] as string[];
  const paths = new Set<string>();
  for (const url of urls) {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      continue;
    }
    let path: string | null = null;
    const prefix = `/v0/b/${bucket}/o/`;
    try {
      if (parsed.pathname.startsWith(prefix)) {
        path = decodeURIComponent(parsed.pathname.slice(prefix.length));
      } else if (
        parsed.hostname === "storage.googleapis.com" &&
        parsed.pathname.startsWith(`/${bucket}/`)
      ) {
        path = decodeURIComponent(parsed.pathname.slice(bucket.length + 2));
      }
    } catch {
      continue;
    }
    if (!path || path.includes("..")) continue;
    if (path.startsWith(`inline/${logId}/`) || path.startsWith(`images/${logId}/`)) paths.add(path);
  }
  return [...paths];
};

/** How much of the reported text a report keeps, as it was when reported. */
export const REPORT_SNAPSHOT_MAX = 4000;
export const REPORT_SNAPSHOT_IMAGES_MAX = 20;

/**
 * What was reported, as the reporter saw it: kept on the (server-only) report so an edit
 * afterwards can't hide it from the moderator. The text is cut at REPORT_SNAPSHOT_MAX,
 * so `version` (a digest of the whole thing) is what tells an edit apart, and
 * `imagePaths` holds the log's images from the whole text, wherever they sit in it.
 */
export type ReportSnapshot = {
  content: string;
  images: string[];
  imagePaths: string[];
  version: string;
};

/** The whole text of what a report points at: a post or comment's, a profile's name and place. */
export const reportedText = (
  targetType: ReportTarget,
  data: Record<string, unknown> | undefined,
): string => {
  if (!data) return "";
  if (targetType === "profile") {
    return [data.displayName, data.displayLocation]
      .filter((x) => typeof x === "string" && x)
      .join(" · ");
  }
  if (targetType === "circleMessage") return typeof data.text === "string" ? data.text : "";
  return typeof data.content === "string" ? data.content : "";
};

const imageLinks = (data: Record<string, unknown> | undefined): string[] =>
  Array.isArray(data?.images) ? (data.images.filter((u) => typeof u === "string") as string[]) : [];

/** A circle message's photo, as a Storage path (it keeps no link), or nothing. */
export const circleMessageImagePaths = (data: Record<string, unknown> | undefined): string[] => {
  const path = circlePhotoPath(data);
  return path ? [path] : [];
};

/** A digest of everything reportable in it: its whole text and its photos. */
export const reportedVersion = (
  targetType: ReportTarget,
  data: Record<string, unknown> | undefined,
): string =>
  createHash("sha256")
    .update(JSON.stringify([reportedText(targetType, data), imageLinks(data)]))
    .digest("hex");

export const reportSnapshot = (
  targetType: ReportTarget,
  data: Record<string, unknown> | undefined,
  storage: { bucket: string; logId: string | null },
): ReportSnapshot => ({
  content: reportedText(targetType, data).slice(0, REPORT_SNAPSHOT_MAX),
  images: imageLinks(data).slice(0, REPORT_SNAPSHOT_IMAGES_MAX),
  imagePaths: !data
    ? []
    : targetType === "circleMessage"
      ? circleMessageImagePaths(data)
      : targetType !== "profile"
        ? imagePathsIn(data, storage.bucket, storage.logId).slice(0, REPORT_SNAPSHOT_IMAGES_MAX)
        : [],
  version: reportedVersion(targetType, data),
});

/**
 * Of the images in what a moderator removed, the ones it owns, whose links may be
 * revoked: a processed photo only under the removed post's own folder
 * (images/{logId}/{postId}/), and an inline image (which records no owner) only when
 * nothing left in the log still links it. Anything else belongs to someone else's post.
 */
export const ownedImagePaths = (
  paths: Iterable<string>,
  logId: string,
  removedPostId: string | null,
  stillLinked: ReadonlySet<string>,
): string[] =>
  [...paths].filter((path) =>
    path.startsWith(`images/${logId}/`)
      ? !!removedPostId && path.startsWith(`images/${logId}/${removedPostId}/`)
      : path.startsWith(`inline/${logId}/`) && !stillLinked.has(path),
  );
