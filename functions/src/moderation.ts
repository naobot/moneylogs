import { onCall, HttpsError } from "firebase-functions/v2/https";
import { defineSecret } from "firebase-functions/params";
import { logger } from "firebase-functions";
import { DocumentSnapshot, FieldValue, getFirestore } from "firebase-admin/firestore";
import { apply, callerUserDoc } from "./friends";
import { pairId } from "./friendsPlan";
import { audit, requireAdmin } from "./admin";
import { blocksRef } from "./blocks";
import { deleteTreeRootLast } from "./deleteTree";
import { keepRemovedCopy } from "./removedContent";
import { APP_URL, RESEND_API_KEY, sendEmail } from "./email/resend";
import { reportError, withSentryCall } from "./sentry";
import {
  excerpt,
  parseBlockRequest,
  parseReportRequest,
  parseResolveRequest,
  reportEmail,
  REPORTS_PER_DAY,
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
  const ref = snap.get(targetType === "post" ? "author" : "authorId") as
    | { id?: unknown }
    | undefined;
  return typeof ref?.id === "string" ? ref.id : null;
};

const dayKey = () => new Date().toISOString().slice(0, 10);

/**
 * Report a post, comment or profile. Anyone signed in can report, guests too: reporting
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
        reason: req.reason,
        ...(req.note ? { note: req.note } : {}),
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

/** Resolve the caller and the person they're blocking, or throw. */
const blockParties = async (uid: string | undefined, data: unknown) => {
  if (!uid) throw new HttpsError("unauthenticated", "Sign in first.");
  const req = parseBlockRequest(data);
  if (!req) throw new HttpsError("invalid-argument", "Expected { otherUserDocId }.");
  const db = getFirestore();
  const me = await callerUserDoc(db, uid);
  if (me.id === req.otherUserDocId) throw new HttpsError("invalid-argument", "That's you.");
  const other = await db.collection("users").doc(req.otherUserDocId).get();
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

/** Unblock someone. Doesn't make you friends again. */
export const unblockUser = onCall(
  withSentryCall("unblockUser", async (request) => {
    const { db, me, other } = await blockParties(request.auth?.uid, request.data);
    await blocksRef(db, me.id).doc(other.id).delete();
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
  logId: string | null;
  reason: ReportReason;
  note: string | null;
  excerpt: string;
  images: number;
  gone: boolean;
  createdAt: string | null;
};

/** Open reports, newest first, each with a short look at what was reported. */
export const adminReportsList = onCall(
  withSentryCall("adminReportsList", async (request) => {
    requireAdmin(request);
    const db = getFirestore();
    // No orderBy: status + createdAt would need a composite index for a short list.
    const snap = await db.collection("reports").where("status", "==", "open").limit(200).get();
    const reports = await Promise.all(
      snap.docs.map(async (d): Promise<AdminReport> => {
        const r = d.data();
        const [target, author] = await Promise.all([
          db.doc(r.targetPath as string).get(),
          db
            .collection("users")
            .doc(r.targetUserDocId as string)
            .get(),
        ]);
        const text =
          r.targetType === "profile"
            ? [target.get("displayName"), target.get("displayLocation")].filter(Boolean).join(" · ")
            : target.get("content");
        const images = target.get("images");
        return {
          id: d.id,
          targetType: r.targetType,
          targetPath: r.targetPath,
          targetUserDocId: r.targetUserDocId,
          targetUid: (author.get("userId") as string | undefined) ?? null,
          targetName: (author.get("displayName") as string | undefined) ?? null,
          logId: r.logId ?? null,
          reason: r.reason,
          note: r.note ?? null,
          excerpt: excerpt(text),
          images: Array.isArray(images) ? images.length : 0,
          gone: !target.exists,
          createdAt: r.createdAt?.toDate?.().toISOString() ?? null,
        };
      }),
    );
    reports.sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
    return { reports };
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
      const target = db.doc(targetPath);
      if ((await target.get()).exists) {
        // A copy first, so a mistaken delete can be put back (removedContent.ts).
        removedId = await keepRemovedCopy(db, target, {
          targetType,
          reportId: req.reportId,
          authorUserDocId: (report.get("targetUserDocId") as string | undefined) ?? null,
          logId: (report.get("logId") as string | undefined) ?? null,
          adminUid,
        });
        if (targetType === "post") {
          await deleteTreeRootLast(db, target);
        } else {
          const batch = db.batch();
          batch.delete(target);
          batch.update(target.parent.parent!, { commentCount: FieldValue.increment(-1) });
          await batch.commit();
        }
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
