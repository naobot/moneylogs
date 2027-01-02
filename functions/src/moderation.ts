import { randomUUID } from "node:crypto";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { defineSecret } from "firebase-functions/params";
import { logger } from "firebase-functions";
import { DocumentSnapshot, FieldValue, Firestore, getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { apply, callerUserDoc } from "./friends";
import { pairId } from "./friendsPlan";
import { audit, requireAdmin } from "./admin";
import { blocksRef } from "./blocks";
import { removeKeepingCopy } from "./removedContent";
import { canViewLogAs } from "./logVisibilityPlan";
import { memberIdsOf } from "./logInvitesPlan";
import {
  commentNotificationId,
  notificationRecipients,
  type NotifiablePost,
} from "./notifications";
import { APP_URL, RESEND_API_KEY, sendEmail } from "./email/resend";
import { reportError, withSentryCall } from "./sentry";
import {
  type CopiedDoc,
  excerpt,
  imagePathsIn,
  ownedImagePaths,
  circleMessageImagePaths,
  parseBlockRequest,
  parseReportRequest,
  parseResolveRequest,
  reportEmail,
  REPORTS_PER_DAY,
  reportedText,
  reportedVersion,
  reportSnapshot,
  type ReportSnapshot,
  reportTargetPath,
  type ReportReason,
  type ReportTarget,
} from "./moderationPlan";

/**
 * Reporting content and blocking people (App Store guideline 1.2).
 *
 * - users/{userDocId}/blocks/{blockedUserDocId}: who someone has blocked. The owner can
 *   read it (to hide that person's posts and comments); only these callables write it.
 * - reports/{id}: what was reported, for the /admin queue. Server-only.
 * - report_counts/{uid}: a per-day counter that caps reports per person. Server-only.
 * - removed_content/{id}: a restorable copy of what a moderator deleted. Server-only.
 *
 * Blocking unfriends (the same transaction as removeFriend), and every way of reaching
 * someone (friend requests, invite links, log invites) checks blocks in both directions,
 * and joining a log (social or financial) is refused when any member has blocked you
 * (blocks.ts). Gifts and pokes need an accepted friendship,
 * so they stop on their own. Comment and reaction notifications skip anyone who blocked
 * the actor.
 */

/**
 * Where new reports are emailed. A secret, so the address stays out of the repo:
 *   firebase functions:secrets:set MODERATION_EMAIL
 * Under the emulator the email is only logged (as sendEmail does).
 */
export const MODERATION_EMAIL = defineSecret("MODERATION_EMAIL");

/** Who wrote what a report points at (a user doc id), or null if it's gone. */
const authorOf = (targetType: ReportTarget, snap: DocumentSnapshot): string | null => {
  if (!snap.exists) return null;
  if (targetType === "profile") return snap.id;
  if (targetType === "circleMessage") {
    const author = snap.get("authorDocId");
    return typeof author === "string" ? author : null;
  }
  const ref = snap.get(targetType === "post" ? "author" : "authorId") as
    | { id?: unknown }
    | undefined;
  return typeof ref?.id === "string" ? ref.id : null;
};

const dayKey = () => new Date().toISOString().slice(0, 10);

/**
 * Report a post, comment, profile or circle message. Anyone signed in can report, guests too: reporting
 * is never gated on a confirmed email.
 */
export const reportContent = onCall(
  { secrets: [RESEND_API_KEY, MODERATION_EMAIL] },
  withSentryCall("reportContent", async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Sign in first.");
    const req = parseReportRequest(request.data);
    if (!req) throw new HttpsError("invalid-argument", "That report wasn't complete.");

    const db = getFirestore();
    const me = await callerUserDoc(db, uid);
    const targetPath = reportTargetPath(req);
    const target = await db.doc(targetPath).get();
    const targetUserDocId = authorOf(req.targetType, target);
    if (!targetUserDocId) throw new HttpsError("not-found", "That's no longer there.");
    if (targetUserDocId === me.id) throw new HttpsError("invalid-argument", "That's yours.");

    // Which log it's in, for context in the queue (a comment's post holds the log).
    const post =
      req.targetType === "post"
        ? target
        : req.targetType === "comment"
          ? await db.collection("log_posts").doc(req.targetId).get()
          : null;
    const logId = ((post?.get("group") as { id?: string } | undefined)?.id ?? null) as
      | string
      | null;
    // Only what you can see: someone who lost access to a members-only log (or never had
    // it) gets the same answer as for something deleted.
    if (req.targetType === "circleMessage") {
      // Only someone in the circle can see its talk.
      const circle = await db.collection("circles").doc(req.targetId).get();
      const memberUids = circle.get("memberUids");
      if (!Array.isArray(memberUids) || !memberUids.includes(uid)) {
        throw new HttpsError("not-found", "That's no longer there.");
      }
    } else if (req.targetType !== "profile") {
      const log = logId ? await db.collection("log_groups").doc(logId).get() : null;
      const viewer = {
        uid,
        anonymous: request.auth?.token.firebase?.sign_in_provider === "anonymous",
      };
      if (!log?.exists || !canViewLogAs(log.data(), viewer)) {
        throw new HttpsError("not-found", "That's no longer there.");
      }
    }

    const countRef = db.collection("report_counts").doc(uid);
    const reportRef = db.collection("reports").doc();
    await db.runTransaction(async (tx) => {
      const counter = await tx.get(countRef);
      const today = dayKey();
      const count = counter.get("day") === today ? ((counter.get("count") as number) ?? 0) : 0;
      if (count >= REPORTS_PER_DAY) {
        throw new HttpsError(
          "resource-exhausted",
          "That's a lot of reports today. Try again tomorrow.",
        );
      }
      tx.set(countRef, { day: today, count: count + 1 });
      tx.set(reportRef, {
        reporterUid: uid,
        reporterUserDocId: me.id,
        targetType: req.targetType,
        targetPath,
        targetUserDocId,
        logId,
        ...(req.targetType === "circleMessage" ? { circleId: req.targetId } : {}),
        reason: req.reason,
        ...(req.note ? { note: req.note } : {}),
        // As reported, so an edit afterwards can't hide it from the moderator.
        snapshot: reportSnapshot(req.targetType, target.data(), {
          bucket: getStorage().bucket().name,
          logId,
        }),
        status: "open",
        createdAt: FieldValue.serverTimestamp(),
      });
    });

    // The report is saved either way; a failed email only means checking /admin.
    try {
      const to = process.env.FUNCTIONS_EMULATOR === "true" ? "" : MODERATION_EMAIL.value();
      const email = reportEmail(
        { id: reportRef.id, targetType: req.targetType, reason: req.reason },
        APP_URL.value(),
      );
      if (to) await sendEmail({ to, ...email });
      else logger.info("report email (not sent: no MODERATION_EMAIL)", { subject: email.subject });
    } catch (error) {
      reportError(error, {
        action: "report_email",
        level: "warning",
        extra: { reportId: reportRef.id },
      });
    }
    return { ok: true };
  }),
);

/** Resolve the caller and the id of the person they're blocking or unblocking, or throw. */
const blockCaller = async (uid: string | undefined, data: unknown) => {
  if (!uid) throw new HttpsError("unauthenticated", "Sign in first.");
  const req = parseBlockRequest(data);
  if (!req) throw new HttpsError("invalid-argument", "Expected { otherUserDocId }.");
  const db = getFirestore();
  const me = await callerUserDoc(db, uid);
  if (me.id === req.otherUserDocId) throw new HttpsError("invalid-argument", "That's you.");
  return { db, me, otherId: req.otherUserDocId };
};

/** As blockCaller, and the person must still have an account (a new block). */
const blockParties = async (uid: string | undefined, data: unknown) => {
  const { db, me, otherId } = await blockCaller(uid, data);
  const other = await db.collection("users").doc(otherId).get();
  if (!other.exists) throw new HttpsError("not-found", "No such user.");
  return { db, me, other };
};

/**
 * Block someone: unfriends them (clearing requests and pokes either way, as removeFriend
 * does) and records the block, in one transaction. They aren't told.
 */
export const blockUser = onCall(
  withSentryCall("blockUser", async (request) => {
    const { db, me, other } = await blockParties(request.auth?.uid, request.data);
    const pairRef = db.collection("friendships").doc(pairId(me.id, other.id));
    await db.runTransaction(async (tx) => {
      const pair = await tx.get(pairRef);
      if (pair.exists) apply(tx, "delete", { db, me, other, pairRef });
      tx.set(blocksRef(db, me.id).doc(other.id), {
        uid: other.get("userId") ?? null,
        at: FieldValue.serverTimestamp(),
      });
    });
    return { blocked: true };
  }),
);

/**
 * Unblock someone. Doesn't make you friends again. Works after they've deleted their
 * account too, so the entry can be cleared from your list.
 */
export const unblockUser = onCall(
  withSentryCall("unblockUser", async (request) => {
    const { db, me, otherId } = await blockCaller(request.auth?.uid, request.data);
    await blocksRef(db, me.id).doc(otherId).delete();
    return { blocked: false };
  }),
);

export type AdminReport = {
  id: string;
  targetType: ReportTarget;
  targetPath: string;
  targetUserDocId: string;
  /** The author's auth uid, for the admin look-up. */
  targetUid: string | null;
  targetName: string | null;
  /** Who reported it (null name: their account is gone). */
  reporterUserDocId: string | null;
  reporterUid: string | null;
  reporterName: string | null;
  logId: string | null;
  logTitle: string | null;
  /** The post's date (a post), or the post a comment is on, for finding it in the log. */
  postDate: string | null;
  /** A comment's post: who wrote it and how it starts. */
  onPost: { authorName: string | null; excerpt: string } | null;
  reason: ReportReason;
  note: string | null;
  /** The content now. */
  excerpt: string;
  images: number;
  /** The content as reported, when it has changed since (an edit), else null. */
  reported: string | null;
  gone: boolean;
  createdAt: string | null;
};

/** Whether what a report points at has been edited since it was reported. */
const editedSince = (
  targetType: ReportTarget,
  target: DocumentSnapshot,
  snapshot: Partial<ReportSnapshot> | undefined,
): boolean =>
  target.exists &&
  typeof snapshot?.version === "string" &&
  reportedVersion(targetType, target.data()) !== snapshot.version;

/** Open reports, newest first, each with a short look at what was reported. */
export const adminReportsList = onCall(
  withSentryCall("adminReportsList", async (request) => {
    requireAdmin(request);
    const db = getFirestore();
    // No orderBy: status + createdAt would need a composite index for a short list.
    const snap = await db.collection("reports").where("status", "==", "open").limit(200).get();
    // Reports often share a log, a post or a reporter: read each document once.
    const cache = new Map<string, Promise<DocumentSnapshot>>();
    const read = (path: string) => {
      if (!cache.has(path)) cache.set(path, db.doc(path).get());
      return cache.get(path)!;
    };
    const iso = (v: unknown) =>
      (v as { toDate?: () => Date } | undefined)?.toDate?.().toISOString() ?? null;
    const reports = await Promise.all(
      snap.docs.map(async (d): Promise<AdminReport> => {
        const r = d.data();
        const targetType = r.targetType as ReportTarget;
        const targetPath = r.targetPath as string;
        const postPath =
          targetType === "post"
            ? targetPath
            : targetType === "comment"
              ? db.doc(targetPath).parent.parent!.path
              : null;
        const reporterId = typeof r.reporterUserDocId === "string" ? r.reporterUserDocId : null;
        const [target, author, reporter, log, post] = await Promise.all([
          read(targetPath),
          read(`users/${r.targetUserDocId as string}`),
          reporterId ? read(`users/${reporterId}`) : null,
          r.logId ? read(`log_groups/${r.logId as string}`) : null,
          postPath ? read(postPath) : null,
        ]);
        const postAuthorId = (post?.get("author") as { id?: unknown } | undefined)?.id;
        const postAuthor =
          targetType === "comment" && typeof postAuthorId === "string"
            ? await read(`users/${postAuthorId}`)
            : null;
        const text = reportedText(targetType, target.exists ? target.data() : undefined);
        const images =
          targetType === "circleMessage"
            ? circleMessageImagePaths(target.exists ? target.data() : undefined)
            : target.get("images");
        const snapshot = r.snapshot as Partial<ReportSnapshot> | undefined;
        return {
          id: d.id,
          targetType: r.targetType,
          targetPath: r.targetPath,
          targetUserDocId: r.targetUserDocId,
          targetUid: (author.get("userId") as string | undefined) ?? null,
          targetName: (author.get("displayName") as string | undefined) ?? null,
          reporterUserDocId: reporterId,
          reporterUid: (r.reporterUid as string | undefined) ?? null,
          reporterName: (reporter?.get("displayName") as string | undefined) ?? null,
          logId: r.logId ?? null,
          logTitle: (log?.get("title") as string | undefined) ?? null,
          postDate: iso(post?.get("postDate")),
          onPost:
            targetType === "comment" && post?.exists
              ? {
                  authorName: (postAuthor?.get("displayName") as string | undefined) ?? null,
                  excerpt: excerpt(post.get("content")),
                }
              : null,
          reason: r.reason,
          note: r.note ?? null,
          excerpt: excerpt(text),
          images: Array.isArray(images) ? images.length : 0,
          reported: editedSince(targetType, target, snapshot) ? excerpt(snapshot?.content) : null,
          gone: !target.exists,
          createdAt: iso(r.createdAt),
        };
      }),
    );
    reports.sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
    return { reports };
  }),
);

/**
 * Who may have a comment notification about a post: its author, its subscribers, and
 * (in case someone unsubscribed since) the log's members.
 */
const inboxesFor = async (
  db: Firestore,
  post: NotifiablePost | undefined,
  logId: string | null,
) => {
  const ids = new Set(post ? notificationRecipients(post, "") : []);
  if (logId) {
    const log = await db.collection("log_groups").doc(logId).get();
    for (const id of memberIdsOf(log.get("members"))) ids.add(id);
  }
  return [...ids];
};

/** A download link a moderator can open, whoever may see the log. */
const adminImageUrl = async (path: string): Promise<string | null> => {
  const file = getStorage().bucket().file(path);
  const [exists] = await file.exists();
  if (!exists) return null;
  const [meta] = await file.getMetadata();
  let token = String(meta.metadata?.firebaseStorageDownloadTokens ?? "").split(",")[0];
  if (!token) {
    token = randomUUID();
    await file.setMetadata({ metadata: { firebaseStorageDownloadTokens: token } });
  }
  const emulator = process.env.FIREBASE_STORAGE_EMULATOR_HOST;
  const host = emulator ? `http://${emulator}` : "https://firebasestorage.googleapis.com";
  return `${host}/v0/b/${file.bucket.name}/o/${encodeURIComponent(path)}?alt=media&token=${token}`;
};

/** Every log image still linked from the log's posts and comments (after a removal). */
const imagesLinkedInLog = async (
  db: Firestore,
  logId: string,
  bucket: string,
): Promise<Set<string>> => {
  const linked = new Set<string>();
  const posts = await db
    .collection("log_posts")
    .where("group", "==", db.collection("log_groups").doc(logId))
    .get();
  for (const post of posts.docs) {
    for (const path of imagePathsIn(post.data(), bucket, logId)) linked.add(path);
    if (!post.get("commentCount")) continue;
    for (const comment of (await post.ref.collection("comments").get()).docs) {
      for (const path of imagePathsIn(comment.data(), bucket, logId)) linked.add(path);
    }
  }
  return linked;
};

/**
 * After a moderator deletes a post or comment: the comment previews it left in people's
 * inboxes go (a post's comments' too), and its images get new download tokens so links
 * handed out earlier stop working: only images it owns (ownedImagePaths), never a file
 * another post still links. The files stay, for a restore. Safe to repeat.
 */
const cleanUpAfterRemoval = async (
  db: Firestore,
  targetType: ReportTarget,
  targetPath: string,
  logId: string | null,
  docs: readonly CopiedDoc[],
): Promise<void> => {
  // A circle message's photo is its own (each upload has its own name): its link goes.
  if (targetType === "circleMessage") {
    const removed = docs.find((d) => d.path === targetPath)?.data;
    await revokeImageLinks(getStorage().bucket(), circleMessageImagePaths(removed), targetPath);
    return;
  }

  const commentIds = docs
    .filter((d) => /\/comments\/[^/]+$/.test(d.path))
    .map((d) => d.path.split("/").pop()!);
  const post =
    targetType === "post"
      ? docs.find((d) => d.path === targetPath)?.data
      : (await db.doc(targetPath).parent.parent!.get()).data();
  if (commentIds.length) {
    const inboxes = await inboxesFor(db, post as NotifiablePost | undefined, logId);
    const bulk = db.bulkWriter();
    for (const userId of inboxes) {
      for (const commentId of commentIds) {
        void bulk.delete(
          db
            .collection("users")
            .doc(userId)
            .collection("notifications")
            .doc(commentNotificationId(commentId)),
        );
      }
    }
    await bulk.close();
  }

  if (!logId) return;
  const bucket = getStorage().bucket();
  const found = new Set(docs.flatMap((d) => imagePathsIn(d.data, bucket.name, logId)));
  // Only images the removed content owns: another post may link the same file.
  const hasInline = [...found].some((path) => path.startsWith("inline/"));
  const paths = ownedImagePaths(
    found,
    logId,
    targetType === "post" ? targetPath.split("/").pop()! : null,
    hasInline ? await imagesLinkedInLog(db, logId, bucket.name) : new Set(),
  );
  await revokeImageLinks(bucket, paths, targetPath);
};

/** New download tokens for removed content's images, so links handed out stop working. */
const revokeImageLinks = async (
  bucket: ReturnType<ReturnType<typeof getStorage>["bucket"]>,
  paths: readonly string[],
  targetPath: string,
) => {
  let failures = 0;
  for (const path of paths) {
    try {
      const file = bucket.file(path);
      await file.setMetadata({ metadata: { firebaseStorageDownloadTokens: randomUUID() } });
      // Processed before token links: a public object at a plain URL.
      if (path.startsWith("images/")) await file.makePrivate();
    } catch (error) {
      if ((error as { code?: number })?.code === 404) continue;
      failures++;
      reportError(error, { action: "revoke_removed_image", level: "warning", extra: { path } });
    }
  }
  if (failures) throw new Error(`Couldn't revoke ${failures} image link(s) for ${targetPath}`);
};

export type AdminReportDetail = {
  /** The text as reported (bounded), and now in full, if it's still there. */
  reportedContent: string;
  currentContent: string | null;
  /** Edited since it was reported (text or photos, anywhere in it). */
  changed: boolean;
  /** Links a moderator can open, for the images as reported and now. */
  reportedImages: string[];
  currentImages: string[];
};

/**
 * One report in full, for the moderator: the reported text and images as they were
 * reported and as they are now, with image links that work whoever may see the log, so a
 * members-only log can be reviewed without joining it.
 */
export const adminReportDetail = onCall(
  withSentryCall("adminReportDetail", async (request) => {
    requireAdmin(request);
    const reportId = (request.data as { reportId?: unknown } | null)?.reportId;
    if (typeof reportId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(reportId)) {
      throw new HttpsError("invalid-argument", "Expected { reportId }.");
    }
    const db = getFirestore();
    const report = await db.collection("reports").doc(reportId).get();
    if (!report.exists) throw new HttpsError("not-found", "No such report.");
    const targetType = report.get("targetType") as ReportTarget;
    const logId = (report.get("logId") as string | undefined) ?? null;
    const target = await db.doc(report.get("targetPath") as string).get();
    const snapshot = (report.get("snapshot") ?? {}) as Partial<ReportSnapshot>;
    const bucket = getStorage().bucket().name;
    const links = async (paths: Iterable<string>) =>
      (await Promise.all([...new Set(paths)].map(adminImageUrl))).filter(
        (url): url is string => !!url,
      );
    // As reported: the photos, and the inline images found in the whole text when it
    // was reported (the kept text may be cut before them).
    const reportedPaths = [
      ...imagePathsIn({ images: snapshot.images ?? [] }, bucket, logId),
      ...(snapshot.imagePaths ?? []),
    ];
    const detail: AdminReportDetail = {
      reportedContent: snapshot.content ?? "",
      currentContent: target.exists ? reportedText(targetType, target.data()) : null,
      changed: editedSince(targetType, target, snapshot),
      reportedImages: await links(reportedPaths),
      currentImages: !target.exists
        ? []
        : targetType === "circleMessage"
          ? await links(circleMessageImagePaths(target.data()))
          : targetType !== "profile"
            ? await links(imagePathsIn(target.data()!, bucket, logId))
            : [],
    };
    return detail;
  }),
);

/**
 * Close a report: dismiss it, or delete the reported post or comment (keeping a copy for
 * REMOVED_KEEP_DAYS that /admin can restore, removedContent.ts). Profiles can't be
 * deleted here; look the person up and use account deletion for that. Other open
 * reports on the same content close with it.
 */
export const adminResolveReport = onCall(
  withSentryCall("adminResolveReport", async (request) => {
    const adminUid = requireAdmin(request);
    const req = parseResolveRequest(request.data);
    if (!req) throw new HttpsError("invalid-argument", "Expected { reportId, action }.");
    const db = getFirestore();
    const reportRef = db.collection("reports").doc(req.reportId);
    const report = await reportRef.get();
    if (!report.exists) throw new HttpsError("not-found", "No such report.");
    const targetType = report.get("targetType") as ReportTarget;
    const targetPath = report.get("targetPath") as string;

    let removedId: string | null = null;
    if (req.action === "delete_content") {
      if (targetType === "profile") {
        throw new HttpsError("failed-precondition", "Delete the account to remove a profile.");
      }
      const logId = (report.get("logId") as string | undefined) ?? null;
      // Deleted with a copy kept, in one transaction, so a mistaken delete can be put
      // back as it was (removedContent.ts).
      const removal = await removeKeepingCopy(db, db.doc(targetPath), {
        targetType,
        reportId: req.reportId,
        authorUserDocId: (report.get("targetUserDocId") as string | undefined) ?? null,
        logId,
        adminUid,
      });
      if (removal) {
        removedId = removal.removedId;
        // The copies of it elsewhere: comment previews in inboxes, and image links.
        // Retried by hand only, so failures are reported, never thrown: it's deleted.
        await cleanUpAfterRemoval(db, targetType, targetPath, logId, removal.docs).catch((error) =>
          reportError(error, {
            action: "report_removal_cleanup",
            extra: { removedId: removal.removedId },
          }),
        );
      }
    }

    const status = req.action === "dismiss" ? "dismissed" : "actioned";
    const same = await db.collection("reports").where("targetPath", "==", targetPath).get();
    const batch = db.batch();
    for (const d of same.docs) {
      if (d.get("status") === "open") {
        batch.update(d.ref, {
          status,
          resolvedAt: FieldValue.serverTimestamp(),
          resolvedBy: adminUid,
          ...(removedId ? { removedId } : {}),
        });
      }
    }
    await batch.commit();
    await audit(db, adminUid, `report_${req.action}`, {
      reportId: req.reportId,
      targetType,
      targetPath,
      ...(removedId ? { removedId } : {}),
    });
    return { status, closed: same.docs.filter((d) => d.get("status") === "open").length };
  }),
);
