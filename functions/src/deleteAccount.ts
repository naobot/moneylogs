import { onCall, HttpsError } from "firebase-functions/v2/https";
import {
  BulkWriter,
  DocumentData,
  DocumentReference,
  FieldValue,
  Firestore,
  getFirestore,
} from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import {
  DELETED_USER_NAME,
  isRecentSignIn,
  planLedgerExit,
  planPostCleanup,
  planSocialExit,
} from "./deleteAccountPlan";
import { commentNotificationId, notificationRecipients } from "./notifications";
import { anonymiseCopiedDocs, type CopiedDoc } from "./moderationPlan";
import { friendAcceptedNotificationId, friendRequestNotificationId } from "./friendsPlan";
import { purgeLog } from "./purgeLog";
import { reportError, withSentryCall } from "./sentry";
import { deleteTreeRootLast } from "./deleteTree";
import { removeFromCircle } from "./circles";

type Failures = { count: number; record: (what: string) => (err: unknown) => void };

const trackFailures = (): Failures => {
  const failures: Failures = {
    count: 0,
    record: (what) => (err) => {
      failures.count++;
      reportError(err, { action: "delete_account_write", extra: { what } });
    },
  };
  return failures;
};

/** Firestore `in` queries take at most 30 values; users have one doc in practice. */
const IN_LIMIT = 30;

/**
 * Anonymise the person's footprint in a social log that stays for its other members:
 * author names on their posts and comments, their reactions and comment subscriptions,
 * the cached analytics names, and the comment notifications they caused in others' inboxes.
 * (Removing reactions also lets notifyOnReaction delete those reaction notifications.)
 */
const anonymiseInGroup = async (
  db: Firestore,
  bulk: BulkWriter,
  failures: Failures,
  groupRef: DocumentReference,
  groupData: DocumentData,
  userRefs: DocumentReference[],
  userDocIds: ReadonlySet<string>,
) => {
  const posts = await db.collection("log_posts").where("group", "==", groupRef).get();
  const analyticsPosts = (groupData.analytics?.posts ?? {}) as Record<string, unknown>;
  const groupUpdate: Record<string, unknown> = {};

  for (const post of posts.docs) {
    const data = post.data();
    const cleanup = planPostCleanup(data, userDocIds);
    if (cleanup) {
      const update: Record<string, unknown> = {};
      for (const key of cleanup.reactionKeys) update[`reactions.${key}`] = FieldValue.delete();
      if (cleanup.unsubscribe) update.commentSubscribers = FieldValue.arrayRemove(...userRefs);
      if (cleanup.isAuthor) update.authorName = DELETED_USER_NAME;
      bulk.update(post.ref, update).catch(failures.record(`clean up post ${post.id}`));
    }
    const authorId = (data.author as DocumentReference | undefined)?.id;
    if (authorId && userDocIds.has(authorId) && post.id in analyticsPosts) {
      groupUpdate[`analytics.posts.${post.id}.authorDisplayName`] = DELETED_USER_NAME;
    }

    if (!data.commentCount) continue;
    const comments = await post.ref
      .collection("comments")
      .where("authorId", "in", userRefs.slice(0, IN_LIMIT))
      .get();
    // Everyone who was notified about these comments (author and subscribers).
    const recipients = notificationRecipients(data, "").filter((id) => !userDocIds.has(id));
    for (const comment of comments.docs) {
      if (comment.data().authorName !== DELETED_USER_NAME) {
        bulk
          .update(comment.ref, { authorName: DELETED_USER_NAME })
          .catch(failures.record(`anonymise comment ${comment.id}`));
      }
      for (const recipient of recipients) {
        bulk
          .delete(
            db
              .collection("users")
              .doc(recipient)
              .collection("notifications")
              .doc(commentNotificationId(comment.id)),
          )
          .catch(failures.record(`delete comment notification for ${recipient}`));
      }
    }
  }

  if (Object.keys(groupUpdate).length) {
    bulk.update(groupRef, groupUpdate).catch(failures.record(`anonymise analytics ${groupRef.id}`));
  }
};

/** Auth uid behind a user doc, for passing on a log's creatorship. */
const uidOfUserDoc = async (db: Firestore, userDocId: string): Promise<string | undefined> => {
  const snap = await db.collection("users").doc(userDocId).get();
  const uid = snap.data()?.userId;
  return typeof uid === "string" && uid ? uid : undefined;
};

export type DeleteUserDataResult = { userDocs: number; logsDeleted: number; logsLeft: number };

/**
 * Permanently delete an account: logs they're alone in are deleted, shared logs stay for
 * the other members with their content anonymised, then their user doc (with achievements
 * and notifications) and finally their Auth account are removed. Callers check who may
 * do this (the person themselves, or an admin).
 *
 * Safe to retry: each log's membership is removed only after its content is anonymised,
 * and the Auth account goes last, so a failed run can be finished by calling again.
 */
export const deleteUserData = async (db: Firestore, uid: string): Promise<DeleteUserDataResult> => {
  const userDocs = (await db.collection("users").where("userId", "==", uid).get()).docs;
  const userRefs = userDocs.map((d) => d.ref);
  const userDocIds = new Set(userRefs.map((r) => r.id));
  const failures = trackFailures();
  const stats = { purged: 0, left: 0 };

  // Social logs: from the user docs' `groups` lists and from membership.
  const groupIds = new Set<string>();
  for (const doc of userDocs) {
    // People write their own user doc: anything but a list counts as none.
    const groups: unknown = doc.data().groups;
    for (const id of Array.isArray(groups) ? groups : []) {
      if (typeof id === "string" && id) groupIds.add(id);
    }
  }
  for (const ref of userRefs) {
    const memberOf = await db
      .collection("log_groups")
      .where("members", "array-contains", ref)
      .get();
    for (const d of memberOf.docs) groupIds.add(d.id);
  }

  for (const groupId of groupIds) {
    const groupRef = db.collection("log_groups").doc(groupId);
    const snap = await groupRef.get();
    if (!snap.exists) continue;
    const data = snap.data() as DocumentData;
    const plan = planSocialExit(data, uid, userDocIds);

    if (plan.action === "purge") {
      await purgeLog(db, "social", groupId, data);
      stats.purged++;
    } else if (plan.action === "leave") {
      const bulk = db.bulkWriter();
      await anonymiseInGroup(db, bulk, failures, groupRef, data, userRefs, userDocIds);
      await bulk.close();
      if (failures.count) break;

      const update: Record<string, unknown> = { members: FieldValue.arrayRemove(...userRefs) };
      if (plan.transferCreator) {
        const next = await uidOfUserDoc(db, plan.remainingMemberIds[0]);
        update.createdBy = next ?? FieldValue.delete();
      }
      await groupRef.update(update);
      stats.left++;
    }
  }

  // Financial logs (including the personal one).
  if (!failures.count) {
    const ledgers = await db.collection("ledgers").where("memberUids", "array-contains", uid).get();
    for (const ledger of ledgers.docs) {
      const plan = planLedgerExit(ledger.data(), uid, userDocIds);
      if (plan.action === "purge") {
        await purgeLog(db, "financial", ledger.id, ledger.data());
        stats.purged++;
        continue;
      }
      if (plan.action !== "leave") continue;

      const entries = await ledger.ref.collection("entries").where("authorUid", "==", uid).get();
      // Their scheduled payments stop: nobody's left to log them for.
      const schedules = await ledger.ref.collection("schedules").where("ownerUid", "==", uid).get();
      const bulk = db.bulkWriter();
      for (const entry of entries.docs) {
        if (entry.data().authorName === DELETED_USER_NAME) continue;
        bulk
          .update(entry.ref, { authorName: DELETED_USER_NAME })
          .catch(failures.record(`anonymise entry ${entry.id}`));
      }
      for (const schedule of schedules.docs) {
        bulk.delete(schedule.ref).catch(failures.record(`delete schedule ${schedule.id}`));
      }
      await bulk.close();
      if (failures.count) break;

      // Re-plan inside a transaction: someone may have joined since the read above.
      await db.runTransaction(async (tx) => {
        const fresh = await tx.get(ledger.ref);
        if (!fresh.exists) return;
        const freshPlan = planLedgerExit(fresh.data() as DocumentData, uid, userDocIds);
        if (freshPlan.action !== "leave") return;
        tx.update(ledger.ref, {
          members: freshPlan.members,
          memberUids: freshPlan.memberUids,
          ...(freshPlan.createdBy ? { createdBy: freshPlan.createdBy } : {}),
        });
        // Their past notes for the autocomplete, in the same transaction as leaving: the
        // updateNoteSuggestions trigger reads the ledger in its own transaction, so it
        // either writes before this (and the doc goes here) or sees they've left (and
        // writes nothing). Deleting earlier would let a late trigger put the doc back.
        tx.delete(ledger.ref.collection("noteSuggestions").doc(uid));
      });
      stats.left++;
    }
  }

  // Posts they wrote in logs they'd already left (author names only).
  if (!failures.count && userRefs.length) {
    const authored = await db
      .collection("log_posts")
      .where("author", "in", userRefs.slice(0, IN_LIMIT))
      .get();
    const bulk = db.bulkWriter();
    for (const post of authored.docs) {
      if (post.data().authorName === DELETED_USER_NAME) continue;
      bulk
        .update(post.ref, { authorName: DELETED_USER_NAME })
        .catch(failures.record(`anonymise post ${post.id}`));
    }
    await bulk.close();
  }

  // Goal circles: they leave each one (a circle left empty goes with its talk; their
  // messages in the others stay and show as "deleted user"), and invites to them go.
  if (!failures.count) {
    const memberOf = await db
      .collection("circles")
      .where("memberUids", "array-contains", uid)
      .get();
    for (const circle of memberOf.docs) {
      await removeFromCircle(db, circle.id, userDocIds).catch(
        failures.record(`leave circle ${circle.id}`),
      );
    }
    // Best effort: an invite holds nothing of theirs but their ids, can't be used once
    // they're gone, and goes with its circle anyway. The query needs the circleInvites.uid
    // collection-group index; if it isn't there (not deployed, or still building), the
    // account is deleted all the same and the miss is reported.
    try {
      const invites = await db.collectionGroup("circleInvites").where("uid", "==", uid).get();
      const bulk = db.bulkWriter();
      for (const invite of invites.docs) {
        bulk.delete(invite.ref).catch((err) =>
          reportError(err, {
            action: "delete_account_circle_invite",
            extra: { path: invite.ref.path },
          }),
        );
      }
      await bulk.close();
    } catch (err) {
      reportError(err, { action: "delete_account_circle_invites" });
    }
  }

  // Friendships and requests, and the friend notifications they left in the other
  // person's inbox. (Their own inbox goes with the user doc below. Gifts they gave stay
  // with the recipients; the giver then shows as "deleted user".)
  if (!failures.count) {
    const pairs = await db.collection("friendships").where("uids", "array-contains", uid).get();
    const bulk = db.bulkWriter();
    for (const pair of pairs.docs) {
      const users = (pair.get("users") ?? []) as string[];
      for (const other of users.filter((id) => !userDocIds.has(id))) {
        const inbox = db.collection("users").doc(other).collection("notifications");
        for (const me of userDocIds) {
          for (const id of [friendRequestNotificationId(me), friendAcceptedNotificationId(me)]) {
            bulk.delete(inbox.doc(id)).catch(failures.record(`delete notification ${id}`));
          }
        }
      }
      bulk.delete(pair.ref).catch(failures.record(`delete friendship ${pair.id}`));
    }
    // Pokes and cheers they sent or were sent (src/features/nudges).
    for (const field of ["fromUid", "toUid"]) {
      const nudges = await db.collection("nudges").where(field, "==", uid).get();
      for (const nudge of nudges.docs) {
        bulk.delete(nudge.ref).catch(failures.record(`delete nudge ${nudge.id}`));
      }
    }
    // Their invite links stop working, and their friend code.
    for (const me of userDocIds) {
      const invites = await db.collection("invites").where("inviterId", "==", me).get();
      for (const invite of invites.docs) {
        bulk.delete(invite.ref).catch(failures.record(`delete invite ${invite.id}`));
      }
      const codes = await db.collection("friend_codes").where("userDocId", "==", me).get();
      for (const code of codes.docs) {
        bulk.delete(code.ref).catch(failures.record(`delete friend code ${code.id}`));
      }
    }
    // Moderation's restorable copies of their removed posts and comments (removedContent.ts).
    const copiesSeen = new Set<string>();
    for (const me of userDocIds) {
      const copies = await db
        .collection("removed_content")
        .where("authorUserDocId", "==", me)
        .get();
      for (const copy of copies.docs) {
        bulk.delete(copy.ref).catch(failures.record(`delete removed copy ${copy.id}`));
      }
      // Someone else's removed post they commented on: anonymised as the live one is,
      // so restoring it doesn't bring their name back.
      const mentions = await db
        .collection("removed_content")
        .where("authorIds", "array-contains", me)
        .get();
      for (const copy of mentions.docs) {
        if (userDocIds.has(copy.get("authorUserDocId") as string) || copiesSeen.has(copy.id)) {
          continue;
        }
        copiesSeen.add(copy.id);
        const docs = anonymiseCopiedDocs(
          (copy.get("docs") ?? []) as CopiedDoc[],
          userDocIds,
          DELETED_USER_NAME,
        );
        const authorIds = ((copy.get("authorIds") ?? []) as string[]).filter(
          (id) => !userDocIds.has(id),
        );
        bulk
          .update(copy.ref, { ...(docs ? { docs } : {}), authorIds })
          .catch(failures.record(`anonymise removed copy ${copy.id}`));
      }
    }
    await bulk.close();
  }

  if (failures.count) {
    // The user doc and Auth account still exist, so calling again finishes the job.
    throw new HttpsError("internal", "Some of your data couldn't be removed. Please try again.");
  }

  // The user docs with their achievements and notifications, then the Auth account. Each
  // user doc goes only once everything under it has (deleteTree.ts): it's how a retry
  // finds what's left, and the Auth account stays until then.
  for (const ref of userRefs) await deleteTreeRootLast(db, ref);
  // Their public knick-knack shelves and friends lists (the mirrors also clear these if
  // they fire late).
  for (const ref of userRefs) {
    await db.collection("shelves").doc(ref.id).delete();
    await db.collection("friendLists").doc(ref.id).delete();
  }
  try {
    await getAuth().deleteUser(uid);
  } catch (err) {
    if ((err as { code?: string })?.code !== "auth/user-not-found") throw err;
  }

  return { userDocs: userRefs.length, logsDeleted: stats.purged, logsLeft: stats.left };
};

/**
 * Permanently delete the caller's account (see deleteUserData).
 * Requires a sign-in within the last few minutes (the client re-authenticates first).
 */
export const deleteAccount = onCall(
  { timeoutSeconds: 540, memory: "512MiB" },
  withSentryCall("deleteAccount", async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Sign in to delete your account.");
    if (!isRecentSignIn(request.auth?.token.auth_time, Math.floor(Date.now() / 1000))) {
      throw new HttpsError(
        "failed-precondition",
        "Please confirm your password again before deleting your account.",
      );
    }

    const { userDocs, logsDeleted, logsLeft } = await deleteUserData(getFirestore(), uid);
    console.log(
      `deleteAccount: ${uid}; ${userDocs} user docs, ${logsDeleted} logs deleted, ${logsLeft} logs left`,
    );
    return { deleted: true, logsDeleted, logsLeft };
  }),
);
