import { onCall, HttpsError } from "firebase-functions/v2/https";
import { DocumentData, FieldPath, FieldValue, getFirestore } from "firebase-admin/firestore";
import {
  leaverUserFields,
  monthReviewIdRange,
  parseLeaveLogRequest,
  planLeaveLedger,
  planLeaveSocial,
} from "./leaveLogPlan";
import { planPostCleanup } from "./deleteAccountPlan";
import { logInviteNotificationId } from "./logInvitesPlan";
import { reportError, withSentryCall } from "./sentry";

const refusal = (action: string): HttpsError => {
  switch (action) {
    case "last_member":
      return new HttpsError(
        "failed-precondition",
        "You're the only member left. Delete the log instead.",
      );
    case "personal":
      return new HttpsError("failed-precondition", "Your personal log can't be left.");
    default:
      return new HttpsError("permission-denied", "You're not a member of this log.");
  }
};

/**
 * Leave a shared log (social group or financial ledger). Membership changes in one
 * transaction with the caller's own bookkeeping; their reactions, comment subscriptions,
 * schedules, achievements and notifications for the log are tidied afterwards. Their
 * posts and entries stay under their name. A creator who leaves hands the log to the
 * longest-standing remaining member (leaveLogPlan.ts).
 */
export const leaveLog = onCall(
  { timeoutSeconds: 120 },
  withSentryCall("leaveLog", async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Sign in to leave a log.");
    const req = parseLeaveLogRequest(request.data);
    if (!req) throw new HttpsError("invalid-argument", "Expected { kind, id }.");

    const db = getFirestore();
    const me = (await db.collection("users").where("userId", "==", uid).limit(1).get()).docs[0];
    if (!me) throw new HttpsError("failed-precondition", "Your account isn't set up yet.");
    const myRef = me.ref;
    const social = req.kind === "social";
    const logRef = db.collection(social ? "log_groups" : "ledgers").doc(req.id);

    // Post ids for the comment-subscription keys (social only); read before the transaction.
    const posts = social
      ? (await db.collection("log_posts").where("group", "==", logRef).get()).docs
      : [];

    await db.runTransaction(async (tx) => {
      const snap = await tx.get(logRef);
      if (!snap.exists) throw new HttpsError("not-found", "That log doesn't exist.");
      const data = snap.data() as DocumentData;

      if (social) {
        const plan = planLeaveSocial(data, uid, myRef.id);
        if (plan.action !== "leave") throw refusal(plan.action);
        const update: Record<string, unknown> = { members: plan.members };
        if (plan.newCreatorDocId) {
          const next = await tx.get(db.collection("users").doc(plan.newCreatorDocId));
          const nextUid = next.get("userId");
          update.createdBy = typeof nextUid === "string" && nextUid ? nextUid : FieldValue.delete();
        }
        tx.update(logRef, update);
      } else {
        const plan = planLeaveLedger(req.id, data, uid, myRef.id);
        if (plan.action !== "leave") throw refusal(plan.action);
        tx.update(logRef, {
          members: plan.members,
          memberUids: plan.memberUids,
          ...(plan.createdBy ? { createdBy: plan.createdBy } : {}),
        });
        // In the same transaction as leaving, so a late updateNoteSuggestions trigger
        // can't put it back (see deleteAccount.ts).
        tx.delete(logRef.collection("noteSuggestions").doc(uid));
      }

      const userUpdate: Record<string, unknown> = { groups: FieldValue.arrayRemove(req.id) };
      for (const path of leaverUserFields(
        req.kind,
        req.id,
        posts.map((p) => p.id),
      )) {
        userUpdate[path] = FieldValue.delete();
      }
      tx.update(myRef, userUpdate);
      // An old in-app invite would otherwise let them straight back in without a code.
      tx.delete(myRef.collection("notifications").doc(logInviteNotificationId(req.id)));
    });

    // Tidy-up: best effort. Membership has already changed, so failures are reported
    // rather than surfaced to someone who has successfully left.
    const bulk = db.bulkWriter();
    const record = (what: string) => (err: unknown) =>
      reportError(err, { action: "leave_log_cleanup", extra: { what, logId: req.id } });
    try {
      for (const post of posts) {
        const cleanup = planPostCleanup(post.data(), new Set([myRef.id]));
        if (!cleanup) continue;
        const update: Record<string, unknown> = {};
        for (const key of cleanup.reactionKeys) update[`reactions.${key}`] = FieldValue.delete();
        if (cleanup.unsubscribe) update.commentSubscribers = FieldValue.arrayRemove(myRef);
        // Their authorship stays: they still have an account.
        if (Object.keys(update).length) {
          bulk.update(post.ref, update).catch(record(`post ${post.id}`));
        }
      }
      if (!social) {
        // Their scheduled payments stop: they can't log into this ledger any more.
        const schedules = await logRef.collection("schedules").where("ownerUid", "==", uid).get();
        for (const s of schedules.docs) bulk.delete(s.ref).catch(record(`schedule ${s.id}`));
        const [from, to] = monthReviewIdRange(req.id);
        const reviews = await myRef
          .collection("monthReviews")
          .where(FieldPath.documentId(), ">=", from)
          .where(FieldPath.documentId(), "<", to)
          .get();
        for (const r of reviews.docs) bulk.delete(r.ref).catch(record(`review ${r.id}`));
      }
      for (const sub of ["achievements", "notifications"]) {
        const docs = await myRef.collection(sub).where("groupId", "==", req.id).get();
        for (const d of docs.docs) bulk.delete(d.ref).catch(record(`${sub} ${d.id}`));
      }
    } catch (err) {
      record("queries")(err);
    }
    await bulk.close();

    console.log(`leaveLog: ${uid} left ${req.kind} ${req.id}`);
    return { left: true };
  }),
);
