import { onDocumentUpdated } from "firebase-functions/v2/firestore";
import { getFirestore, FieldValue, WriteBatch } from "firebase-admin/firestore";
import {
  buildReactionNotification,
  chunk,
  diffReactions,
  NotifiablePost,
  notificationRecipients,
  postAuthorRecipients,
  reactionNotificationId,
} from "./notifications";
import { reportError, withSentry } from "./sentry";
import { blockersAmong } from "./blocks";

/**
 * Fan out reaction notifications. Fires on every post update (comment counts, image
 * processing, edits too), so it exits before any reads unless `reactions` changed.
 * Added reactions notify the post's author (unless they've switched reactions off).
 * Removed ones delete the matching notifications by their deterministic id, from
 * subscribers too: older builds notified them as well.
 */
export const notifyOnReaction = onDocumentUpdated(
  "log_posts/{postId}",
  withSentry("notifyOnReaction", async (event) => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!after) return;

    const { added, removed } = diffReactions(before?.reactions, after.reactions);
    if (!added.length && !removed.length) return;

    const { postId } = event.params;
    const post = after as NotifiablePost;
    const db = getFirestore();
    const notificationsOf = (userId: string) =>
      db.collection("users").doc(userId).collection("notifications");

    // Display names for everyone who just reacted (usually one person).
    const actorIds = [...new Set(added.map((change) => change.userId))];
    const actorNames = new Map<string, string>();
    if (added.length) {
      const snaps = await db.getAll(...actorIds.map((id) => db.collection("users").doc(id)));
      for (const snap of snaps) {
        actorNames.set(snap.id, (snap.get("displayName") as string | undefined) ?? "Someone");
      }
    }

    const writes: Array<(batch: WriteBatch) => void> = [];
    const createdAt = FieldValue.serverTimestamp();

    for (const { userId, emoji } of added) {
      const data = buildReactionNotification({
        post,
        postId,
        actorId: userId,
        actorName: actorNames.get(userId) ?? "Someone",
        emoji,
      });
      const id = reactionNotificationId(postId, userId, emoji);
      // An author who has blocked the reactor isn't told.
      const authors = postAuthorRecipients(post, userId);
      const blockers = await blockersAmong(db, userId, authors);
      for (const recipient of authors.filter((r) => !blockers.has(r))) {
        writes.push((batch) =>
          batch.set(notificationsOf(recipient).doc(id), {
            ...data,
            reason: "author",
            createdAt,
            readAt: null,
          }),
        );
      }
    }

    for (const { userId, emoji } of removed) {
      const id = reactionNotificationId(postId, userId, emoji);
      // Deleting a doc that doesn't exist is a no-op, so recipients needn't be exact.
      for (const recipient of notificationRecipients(post, userId)) {
        writes.push((batch) => batch.delete(notificationsOf(recipient).doc(id)));
      }
    }

    try {
      for (const group of chunk(writes)) {
        const batch = db.batch();
        group.forEach((write) => write(batch));
        await batch.commit();
      }
      console.log(
        `notifyOnReaction: post ${postId}, +${added.length} -${removed.length}, ${writes.length} writes`,
      );
    } catch (error) {
      reportError(error, { action: "reaction_notifications", level: "warning" });
    }
  }),
);
