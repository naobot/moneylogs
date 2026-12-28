import { onCall, HttpsError } from "firebase-functions/v2/https";
import {
  DocumentReference,
  FieldValue,
  Firestore,
  getFirestore,
  Timestamp,
  Transaction,
} from "firebase-admin/firestore";
import { audit, requireAdmin } from "./admin";
import { talkCleanupDue } from "./circleNotifyPlan";
import { dayIn } from "./knickknacks";
import {
  authorIdsIn,
  type CopiedDoc,
  excerpt,
  parseRestoreRequest,
  REMOVED_MAX_DOCS,
  REMOVED_COPY_MAX_BYTES,
  removedExpireAtMs,
  restoreOrder,
  type ReportTarget,
} from "./moderationPlan";
import { withSentryCall } from "./sentry";

/**
 * removed_content/{id}: a copy of a post or comment deleted from the /admin reports queue,
 * with everything under it, kept REMOVED_KEEP_DAYS so a mistaken delete can be restored.
 * Server-only (no rule allows it). A TTL policy on expireAt (firestore.indexes.json)
 * deletes it after that. Deleting the author's account deletes it at once; deleting the
 * account of someone who only commented anonymises their part (deleteAccount.ts).
 * Images aren't copied: deleting a post leaves its files in Storage, with new download
 * tokens so earlier links stop working (moderation.ts), and a restored post shows them
 * again because the app looks image links up by path.
 */

const removed = (db: Firestore) => db.collection("removed_content");

/** The document and every document under it, read in the transaction. */
const collectTree = async (tx: Transaction, ref: DocumentReference): Promise<CopiedDoc[]> => {
  const snap = await tx.get(ref);
  const out: CopiedDoc[] = snap.exists ? [{ path: ref.path, data: snap.data()! }] : [];
  for (const collection of await ref.listCollections()) {
    for (const child of (await tx.get(collection)).docs) {
      out.push(...(await collectTree(tx, child.ref)));
    }
  }
  return out;
};

/**
 * Delete a post or comment, with everything under it, and keep a copy in
 * removed_content, in one transaction: the copy is exactly what was deleted, so a reply
 * landing mid-removal is either in both or in neither. Throws, deleting nothing, when
 * it's too big to keep in one document. Null if it was already gone.
 */
export const removeKeepingCopy = async (
  db: Firestore,
  target: DocumentReference,
  meta: {
    targetType: ReportTarget;
    reportId: string;
    authorUserDocId: string | null;
    logId: string | null;
    adminUid: string;
  },
): Promise<{ removedId: string; docs: CopiedDoc[] } | null> => {
  const copyRef = removed(db).doc();
  const parentPost = meta.targetType === "comment" ? target.parent.parent! : null;
  return db.runTransaction(async (tx) => {
    const docs = await collectTree(tx, target);
    if (!docs.length) return null;
    const parent = parentPost ? await tx.get(parentPost) : null;
    if (docs.length > REMOVED_MAX_DOCS || JSON.stringify(docs).length > REMOVED_COPY_MAX_BYTES) {
      throw new HttpsError(
        "failed-precondition",
        "Too big to keep a restorable copy, so nothing was deleted. Delete it from the console.",
      );
    }
    tx.set(copyRef, {
      targetPath: target.path,
      targetType: meta.targetType,
      reportId: meta.reportId,
      authorUserDocId: meta.authorUserDocId,
      // Everyone who wrote any of it, so deleting their account anonymises it here too.
      authorIds: authorIdsIn(docs),
      logId: meta.logId,
      removedBy: meta.adminUid,
      removedAt: FieldValue.serverTimestamp(),
      expireAt: Timestamp.fromMillis(removedExpireAtMs(Date.now())),
      docs,
    });
    for (const d of docs) tx.delete(db.doc(d.path));
    if (parent?.exists) tx.update(parent.ref, { commentCount: FieldValue.increment(-1) });
    return { removedId: copyRef.id, docs };
  });
};

export type AdminRemoved = {
  id: string;
  targetType: ReportTarget;
  targetPath: string;
  logId: string | null;
  authorName: string | null;
  excerpt: string;
  /** Comments and other documents under it, kept with it. */
  under: number;
  removedAt: string | null;
  expireAt: string | null;
};

/** Removed posts and comments still restorable, newest first. */
export const adminRemovedList = onCall(
  withSentryCall("adminRemovedList", async (request) => {
    requireAdmin(request);
    const db = getFirestore();
    const snap = await removed(db).orderBy("removedAt", "desc").limit(100).get();
    const items = await Promise.all(
      snap.docs.map(async (d): Promise<AdminRemoved> => {
        const r = d.data();
        const docs = (r.docs ?? []) as CopiedDoc[];
        const author = r.authorUserDocId
          ? await db
              .collection("users")
              .doc(r.authorUserDocId as string)
              .get()
          : null;
        return {
          id: d.id,
          targetType: r.targetType,
          targetPath: r.targetPath,
          logId: r.logId ?? null,
          authorName: (author?.get("displayName") as string | undefined) ?? null,
          excerpt: excerpt(docs.find((x) => x.path === r.targetPath)?.data.content),
          under: Math.max(0, docs.length - 1),
          removedAt: r.removedAt?.toDate?.().toISOString() ?? null,
          expireAt: r.expireAt?.toDate?.().toISOString() ?? null,
        };
      }),
    );
    return { removed: items };
  }),
);

/**
 * Put a removed post, comment or circle message back as it was, with everything under it,
 * and reopen nothing: its reports are marked restored. A comment needs its post to still
 * exist; a circle message, its circle with the talk not yet cleared.
 */
export const adminRestoreRemoved = onCall(
  withSentryCall("adminRestoreRemoved", async (request) => {
    const adminUid = requireAdmin(request);
    const req = parseRestoreRequest(request.data);
    if (!req) throw new HttpsError("invalid-argument", "Expected { removedId }.");
    const db = getFirestore();
    const copyRef = removed(db).doc(req.removedId);
    const copy = await copyRef.get();
    if (!copy.exists) throw new HttpsError("not-found", "That copy has expired or was restored.");
    const targetType = copy.get("targetType") as ReportTarget;
    const targetPath = copy.get("targetPath") as string;
    const target = db.doc(targetPath);

    if ((await target.get()).exists) {
      throw new HttpsError("failed-precondition", "It's already back.");
    }
    const parentPost = targetType === "comment" ? target.parent.parent! : null;
    if (parentPost && !(await parentPost.get()).exists) {
      throw new HttpsError(
        "failed-precondition",
        "Its post is gone, so the comment can't go back.",
      );
    }
    const docs = restoreOrder((copy.get("docs") ?? []) as CopiedDoc[]);
    const logPath = (docs.find((d) => d.path === targetPath)?.data.group as DocumentReference)
      ?.path;
    if (targetType === "post" && logPath && !(await db.doc(logPath).get()).exists) {
      throw new HttpsError("failed-precondition", "Its log is gone, so the post can't go back.");
    }

    // Parents first, each write awaited in order, so a post is back before its comments.
    // restoredAt tells the onDocumentCreated triggers (index.ts) to leave them be: no
    // fresh createdAt, no comment notifications sent again.
    const restoredAt = FieldValue.serverTimestamp();
    if (targetType === "circleMessage") {
      // Only into talk that's still kept: checked with the write, in one transaction,
      // against the stamp the clean-up puts on first (circleNotify.ts clearCircleTalk).
      // Refused, the copy stays.
      const circleRef = target.parent.parent!;
      await db.runTransaction(async (tx) => {
        const circle = await tx.get(circleRef);
        if (!circle.exists) {
          throw new HttpsError("failed-precondition", "Its circle is gone, so it can't go back.");
        }
        if (
          circle.get("talkClearedAt") ||
          talkCleanupDue(circle.get("period")?.end, dayIn(Date.now(), "UTC"))
        ) {
          throw new HttpsError(
            "failed-precondition",
            "Its circle's talk has been cleared (a month after it ended), so it can't go back.",
          );
        }
        for (const d of docs) tx.set(db.doc(d.path), { ...d.data, restoredAt });
      });
    } else {
      for (const d of docs) await db.doc(d.path).set({ ...d.data, restoredAt });
    }
    if (parentPost) await parentPost.update({ commentCount: FieldValue.increment(1) });
    await copyRef.delete();

    const reports = await db.collection("reports").where("targetPath", "==", targetPath).get();
    const batch = db.batch();
    for (const r of reports.docs) {
      if (r.get("status") === "actioned") {
        batch.update(r.ref, {
          status: "restored",
          restoredAt: FieldValue.serverTimestamp(),
          restoredBy: adminUid,
        });
      }
    }
    await batch.commit();
    await audit(db, adminUid, "report_restore", {
      removedId: req.removedId,
      targetType,
      targetPath,
    });
    return { restored: docs.length };
  }),
);
