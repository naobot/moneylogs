import { onDocumentCreated } from "firebase-functions/v2/firestore";
import { onObjectFinalized } from "firebase-functions/v2/storage";
import { initializeApp } from "firebase-admin/app";
import { getFirestore, FieldValue, Timestamp } from "firebase-admin/firestore";
import { getDownloadURL, getStorage } from "firebase-admin/storage";
import { HttpsError, onCall } from "firebase-functions/https";
import sharp from "sharp";
import { randomUUID } from "node:crypto";
import {
  buildCommentNotification,
  chunk,
  commentNotificationId,
  NotifiablePost,
  notificationRecipients,
  recipientReason,
} from "./notifications";
import { awardMilestoneOnce } from "./awardMilestone";
import { FIRST_COMMENT_ON_OTHERS, FIRST_SOCIAL_ENTRY, isCommentOnOthers } from "./milestones";
import { reportError, withSentry, withSentryCall } from "./sentry";
import { postAmounts } from "./postAmounts";
import { postsForAnalytics, isValidTimeZone, isWellFormedPost } from "./analyticsPosts";
import { absoluteEndMs } from "./logTimeline";
import { canViewLogAs } from "./logVisibilityPlan";
import { blockersAmong } from "./blocks";
import { withoutBlockers } from "./moderationPlan";

initializeApp();
const db = getFirestore();

type FirestoreTimestamp = { seconds: number; nanoseconds: number };
type RawLogPost = {
  id: string;
  author: { id: string };
  currency: string;
  amount: number;
  /** Multi-currency posts; read through postAmounts(), never amount/currency alone. */
  amounts?: Record<string, number>;
  amountsPrimary?: string;
  postDate: FirestoreTimestamp;
  timezone?: string;
  authorName?: string;
};
type UserDoc = { displayName?: string; timezone?: string };
type PostMetadata = { authorDisplayName: string; postTimezone?: string };
type CurrencyPercentiles = { p25: number; p50: number; p75: number };

// When a post is created, update both post metadata AND user tracking
export const updatePostMetadata = onDocumentCreated(
  "log_posts/{postId}",
  withSentry("updatePostMetadata", async (event) => {
    const postData = event.data?.data();
    const { postId } = event.params;

    if (!postData?.author || !postData?.group) return;
    // Put back from the /admin reports queue (removedContent.ts): already stamped.
    if (postData.restoredAt) return;

    const timestamp = FieldValue.serverTimestamp();

    try {
      // The client sets authorName; replace it with the author's own display name.
      const authorName = await verifiedDisplayName(postData.author.id);

      // Batch these operations to use the same timestamp
      const batch = db.batch();

      batch.update(db.collection("log_posts").doc(postId), {
        createdAt: timestamp,
        ...(authorName !== null && authorName !== postData.authorName ? { authorName } : {}),
      });

      // Update the user's lastUpdated field
      batch.update(db.collection("users").doc(postData.author.id), {
        [`lastUpdated.${postData.group.id}`]: timestamp,
      });

      // Update the user's comment subscription (they're auto-subscribed to their own posts)
      batch.update(db.collection("users").doc(postData.author.id), {
        [`commentSubscriptions.${postId}.lastViewedAt`]: timestamp,
      });

      await batch.commit();

      console.log(`Updated user metadata for post ${postId}`);
    } catch (error) {
      reportError(error, { action: "post_metadata" });
    }

    // A first entry in a social log earns the heart-shaped leaf (milestones.ts).
    try {
      await awardMilestoneOnce({ db, userId: postData.author.id, item: FIRST_SOCIAL_ENTRY });
    } catch (error) {
      reportError(error, { action: "award_first_entry", level: "warning" });
    }
  }),
);

// When a comment is created, update post's latestCommentAt and notify the post's author
// and comment subscribers (see notifications.ts).
export const updateCommentMetadata = onDocumentCreated(
  "log_posts/{postId}/comments/{commentId}",
  withSentry("updateCommentMetadata", async (event) => {
    const commentData = event.data?.data();
    const { postId, commentId } = event.params;

    if (!commentData?.authorId) return;
    // Put back from the /admin reports queue (removedContent.ts): no new notifications.
    if (commentData.restoredAt) return;

    const timestamp = FieldValue.serverTimestamp();
    const actorId: string = commentData.authorId.id;
    // The client sets authorName; notifications and the comment itself use the
    // commenter's own display name instead.
    const actorName = await verifiedDisplayName(actorId).catch((error) => {
      reportError(error, { action: "comment_author_name", level: "warning" });
      return null;
    });

    try {
      const batch = db.batch();

      if (actorName !== null && actorName !== commentData.authorName) {
        batch.update(db.collection("log_posts").doc(postId).collection("comments").doc(commentId), {
          authorName: actorName,
        });
      }

      // Update post's latest comment timestamp
      batch.update(db.collection("log_posts").doc(postId), {
        latestCommentAt: timestamp,
      });

      // Update the commenter's subscription tracking (they've now seen this comment)
      batch.update(db.collection("users").doc(actorId), {
        [`commentSubscriptions.${postId}.lastViewedAt`]: timestamp,
      });

      await batch.commit();

      console.log(`Updated comment metadata for post ${postId}`);
    } catch (error) {
      reportError(error, { action: "comment_metadata" });
    }

    const postSnap = await db
      .collection("log_posts")
      .doc(postId)
      .get()
      .catch((error) => {
        reportError(error, { action: "read_commented_post", level: "warning" });
        return null;
      });

    // A first comment on someone else's entry earns the paper crane (milestones.ts).
    try {
      const postAuthorId = (postSnap?.get("author") as { id?: unknown } | undefined)?.id;
      if (isCommentOnOthers(actorId, postAuthorId)) {
        await awardMilestoneOnce({ db, userId: actorId, item: FIRST_COMMENT_ON_OTHERS });
      }
    } catch (error) {
      reportError(error, { action: "award_first_comment", level: "warning" });
    }

    // Notifications, separately so a failure here never holds up the metadata above.
    // Comment ids are unique, so a retried trigger overwrites rather than duplicates.
    try {
      if (!postSnap) return;
      const post = (postSnap.data() ?? {}) as NotifiablePost;
      const candidates = notificationRecipients(post, actorId);
      if (!candidates.length) return;
      const recipientSnaps = await db.getAll(
        ...candidates.map((id) => db.collection("users").doc(id)),
      );
      const existing = recipientSnaps.filter((snap) => snap.exists).map((snap) => snap.id);
      // Anyone who has blocked the commenter isn't told.
      const recipients = withoutBlockers(
        existing,
        actorId,
        await blockersAmong(db, actorId, existing),
      );
      if (!recipients.length) return;

      const notification = buildCommentNotification({
        post,
        postId,
        commentId,
        actorId,
        actorName: actorName ?? "Someone",
        content: commentData.content,
      });
      for (const group of chunk(recipients)) {
        const batch = db.batch();
        for (const recipient of group) {
          batch.set(
            db
              .collection("users")
              .doc(recipient)
              .collection("notifications")
              .doc(commentNotificationId(commentId)),
            {
              ...notification,
              reason: recipientReason(post, recipient),
              createdAt: timestamp,
              readAt: null,
            },
          );
        }
        await batch.commit();
      }
    } catch (error) {
      reportError(error, { action: "comment_notifications", level: "warning" });
    }
  }),
);

export const processUploadedImage = onObjectFinalized(
  withSentry("processUploadedImage", async (event) => {
    const filePath = event.data.name;
    const bucket = event.data.bucket;

    if (!filePath?.startsWith("uploads/")) return;

    const pathParts = filePath.split("/");
    // Expected: uploads/{groupId}/{postId}/{filename}
    if (pathParts.length < 4) return;

    const [, groupId, postId, filename] = pathParts;
    const contentType = event.data.contentType;

    if (!groupId || !postId || !filename) return;
    if (!contentType?.startsWith("image/")) return;

    const adminStorage = getStorage();
    const inputFile = adminStorage.bucket(bucket).file(filePath);

    try {
      const [inputBuffer] = await inputFile.download();

      const outputBuffer = await sharp(inputBuffer)
        .resize({ width: 1200, height: 1200, fit: "inside", withoutEnlargement: true })
        .webp({ quality: 80 })
        .toBuffer();

      const filenameNoExt = filename.replace(/\.[^.]+$/, "");
      const outputPath = `images/${groupId}/${postId}/${filenameNoExt}.webp`;
      const outputFile = adminStorage.bucket(bucket).file(outputPath);

      // With a download token: getDownloadURL (below) refuses a file that has none.
      await outputFile.save(outputBuffer, {
        metadata: {
          contentType: "image/webp",
          metadata: { firebaseStorageDownloadTokens: randomUUID() },
        },
      });
      // A token URL, not a public object. Whoever holds the URL can fetch the image, so
      // it's handed out only inside the post (firestore.rules let only the log's
      // readers see it), and storage.rules stop anyone else fetching the path. Images
      // processed before this were made public and keep their storage.googleapis.com
      // URLs.
      const downloadUrl = await getDownloadURL(outputFile);

      const postRef = db.collection("log_posts").doc(postId);
      await postRef.update({
        images: FieldValue.arrayUnion(downloadUrl),
        pendingImageCount: FieldValue.increment(-1),
      });

      const postSnap = await postRef.get();
      const remaining = postSnap.data()?.pendingImageCount ?? 0;
      if (remaining <= 0) {
        await postRef.update({ imagesProcessing: false });
      }

      await inputFile.delete();

      console.log(`Processed image for post ${postId}: ${outputPath}`);
    } catch (error) {
      reportError(error, { action: "process_image", extra: { filePath } });
      // Flip imagesProcessing off so the UI doesn't hang indefinitely
      try {
        await db.collection("log_posts").doc(postId).update({ imagesProcessing: false });
      } catch (updateError) {
        reportError(updateError, { action: "clear_images_processing" });
      }
    }
  }),
);

export const processGroupAnalytics = onCall(
  withSentryCall("processGroupAnalytics", async (request) => {
    // Older clients also send `groupEnd`; it's ignored. The log's own end date is used, so
    // a caller can't choose which entries count.
    const { groupId } = request.data;

    // LogsSummary only calls this for a signed-in viewer; don't run it for anyone else.
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "Sign in first.");
    }
    if (typeof groupId !== "string" || !groupId) {
      throw new HttpsError("invalid-argument", "Group ID is required");
    }

    // Analytics are worked out once, after the log has ended for every timezone; nobody
    // can redo or overwrite them.
    const groupRef = db.collection("log_groups").doc(groupId);
    const group = await groupRef.get();
    if (!group.exists) throw new HttpsError("not-found", "No such log.");
    // Only someone who may see the log (its visibility) gets it summarised; to anyone
    // else a private log looks like no log at all.
    const viewer = {
      uid: request.auth.uid,
      anonymous: request.auth.token.firebase?.sign_in_provider === "anonymous",
    };
    if (!canViewLogAs(group.data(), viewer)) throw new HttpsError("not-found", "No such log.");
    const storedEnd = group.get("end") as Timestamp | undefined;
    if (!storedEnd) throw new HttpsError("failed-precondition", "This log hasn't ended yet.");
    // Wall-clock logs: `end` is the creator's instant, but later timezones keep posting
    // until the wall-clock end reaches UTC-12 (absoluteEnd on the client).
    const endWallClock = group.get("endWallClock");
    const cutoffMs = absoluteEndMs({
      id: groupId,
      title: "",
      endWallClock: typeof endWallClock === "string" ? endWallClock : undefined,
      endMs: storedEnd.toMillis(),
    });
    if (cutoffMs > Date.now()) {
      throw new HttpsError("failed-precondition", "This log hasn't ended yet.");
    }
    if (group.get("analytics.isCalculated")) return { success: true };

    try {
      // Set up progress tracking
      await updateProgress(groupId, "Gathering group data...", 10);

      // Fetch all log posts for this group, skipping malformed ones (no author or
      // postDate) so older data can't stop the summary.
      const logPosts = (await fetchGroupLogPosts(groupId)).filter(isWellFormedPost);
      await updateProgress(groupId, "Processing spending data...", 40);

      const postsMetadata = await backfillPostMetadata(logPosts);

      // Calculate raw analytics
      const analytics = {
        isCalculated: true,
        processedAt: FieldValue.serverTimestamp(),
        raw: calculateRawAnalytics(logPosts, cutoffMs),
        posts: postsMetadata,
      };

      await updateProgress(groupId, "Saving results...", 80);

      // Write only if the log hasn't changed since it was read: when two viewers open
      // the log at once, the first write wins and the other call stops here.
      try {
        await groupRef.update({ analytics }, { lastUpdateTime: group.updateTime });
      } catch (writeError) {
        if (!isFailedPrecondition(writeError)) throw writeError;
        const latest = await groupRef.get();
        if (latest.get("analytics.isCalculated")) {
          // This call's own progress writes may have landed after the winner cleaned up.
          await clearProgress(groupId);
          return { success: true };
        }
        // The log changed for another reason (a rename, a member joining): try once more.
        await groupRef.update({ analytics }, { lastUpdateTime: latest.updateTime });
      }

      await updateProgress(groupId, "Complete!", 100);

      // Clean up the processing document after a short delay
      setTimeout(async () => {
        try {
          await db.collection("processing").doc(groupId).delete();
          console.log(`Cleaned up processing document for group ${groupId}`);
        } catch (cleanupError) {
          reportError(cleanupError, { action: "analytics_cleanup", level: "warning" });
          // Don't throw here - the main operation succeeded
        }
      }, 5000); // 5 second delay to ensure client sees "Complete!" status

      return { success: true };
    } catch (error) {
      reportError(error, { action: "group_analytics" });

      // Also cleanup on failure
      try {
        await db.collection("processing").doc(groupId).delete();
      } catch (cleanupError) {
        reportError(cleanupError, { action: "analytics_cleanup", level: "warning" });
      }

      const errorMessage = error instanceof Error ? error.message : "Unknown error occurred";
      throw new Error(`Analytics processing failed: ${errorMessage}`);
    }
  }),
);

// Helper functions

// A user's display name from their own user doc (rules let only them change it), or
// null when there's none to go by.
async function verifiedDisplayName(userDocId: string): Promise<string | null> {
  const name = (await db.collection("users").doc(userDocId).get()).get("displayName");
  return typeof name === "string" && name ? name : null;
}

// The Admin SDK reports a failed write precondition (lastUpdateTime) as gRPC code 9.
function isFailedPrecondition(error: unknown): boolean {
  return (error as { code?: unknown })?.code === 9;
}

async function clearProgress(groupId: string) {
  try {
    await db.collection("processing").doc(groupId).delete();
  } catch (error) {
    reportError(error, { action: "analytics_cleanup", level: "warning" });
  }
}

async function updateProgress(groupId: string, step: string, percentage: number) {
  await db
    .collection("processing")
    .doc(groupId)
    .set({
      step,
      percentage,
      isComplete: percentage >= 100,
      updatedAt: FieldValue.serverTimestamp(),
    });
}

async function fetchGroupLogPosts(groupId: string): Promise<RawLogPost[]> {
  const groupRef = db.collection("log_groups").doc(groupId);
  const snapshot = await db.collection("log_posts").where("group", "==", groupRef).get();

  return snapshot.docs.map((doc) => ({
    id: doc.id,
    ...doc.data(),
  })) as RawLogPost[];
}

function calculateRawAnalytics(logPosts: RawLogPost[], cutoffMs: number) {
  const legitimatePosts = postsForAnalytics(logPosts, cutoffMs);

  // Currency totals across all posts
  const totalSpentByCurrency = new Map<string, number>();

  // Member spending tracking
  const memberSpending = new Map<string, Map<string, number>>(); // userId -> currency -> amount

  // Hot posts calculation (most expensive + most commented)
  const postScores = new Map<string, number>();

  // Active hours tracking (UTC-based)
  const hourlyActivity = new Map<number, number>(); // hour (0-23) -> post count

  legitimatePosts.forEach((post) => {
    const authorId = post.author.id;
    if (!memberSpending.has(authorId)) {
      memberSpending.set(authorId, new Map());
    }
    const userCurrencyMap = memberSpending.get(authorId)!;

    // 1 + 2. Total and member spending by currency; a multi-currency post counts
    // towards each of its currencies.
    for (const [currency, amount] of Object.entries(postAmounts(post))) {
      const value = amount ?? 0;
      totalSpentByCurrency.set(currency, (totalSpentByCurrency.get(currency) || 0) + value);
      userCurrencyMap.set(currency, (userCurrencyMap.get(currency) || 0) + value);
    }

    // 3. Hot posts scoring (amount + comment weight)
    // We'll need comment count - for now use a placeholder
    const commentCount = 0; // TODO: We'll fetch this from subcollection
    // The primary (legacy) amount, so scores match those of older posts.
    const expenseScore = (Number(post.amount) || 0) / 100; // Normalize expense impact
    const commentScore = commentCount * 2; // Comments worth 2 points each
    postScores.set(post.id, expenseScore + commentScore);

    // 4. Active hours (UTC-based)
    const postDate = new Date(post.postDate.seconds * 1000);
    const hour = postDate.getUTCHours();
    hourlyActivity.set(hour, (hourlyActivity.get(hour) || 0) + 1);
  });

  // Calculate member percentiles for each currency
  const currencyPercentiles = new Map<string, CurrencyPercentiles>();

  for (const currency of totalSpentByCurrency.keys()) {
    const amounts = Array.from(memberSpending.values())
      .map((userMap) => userMap.get(currency) || 0)
      .filter((amount) => amount > 0)
      .sort((a, b) => a - b);

    if (amounts.length > 0) {
      currencyPercentiles.set(currency, {
        p25: calculatePercentile(amounts, 25),
        p50: calculatePercentile(amounts, 50),
        p75: calculatePercentile(amounts, 75),
      });
    }
  }

  // Convert Maps to objects for Firestore storage
  return {
    totalSpent: Object.fromEntries(totalSpentByCurrency),
    memberRankings: Array.from(memberSpending.entries()).map(([userId, currencyMap]) => ({
      userId,
      totals: Object.fromEntries(currencyMap),
    })),
    hotPosts: Array.from(postScores.entries())
      .sort(([, a], [, b]) => b - a)
      .slice(0, 20)
      .map(([postId, score]) => ({ postId, score })),
    currencyPercentiles: Object.fromEntries(
      Array.from(currencyPercentiles.entries()).map(([currency, percentiles]) => [
        currency,
        percentiles,
      ]),
    ),
    activeHours: Object.fromEntries(hourlyActivity),
  };
}

// Helper function for percentile calculation
function calculatePercentile(sortedArray: number[], percentile: number): number {
  const index = (percentile / 100) * (sortedArray.length - 1);
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  const weight = index % 1;

  if (upper >= sortedArray.length) return sortedArray[sortedArray.length - 1];

  return sortedArray[lower] * (1 - weight) + sortedArray[upper] * weight;
}

async function backfillPostMetadata(logPosts: RawLogPost[]) {
  const backfilledPosts: { [postId: string]: PostMetadata } = {};

  // Get unique author IDs
  const uniqueAuthorIds = [...new Set(logPosts.map((post) => post.author.id))];

  // Batch fetch all user documents - fix the async handling
  const userDataMap = new Map<string, UserDoc>();

  // Use Promise.all to handle async operations properly
  const userFetchPromises = uniqueAuthorIds.map(async (authorId) => {
    try {
      const userDoc = await db.collection("users").doc(authorId).get();
      if (userDoc.exists) {
        userDataMap.set(authorId, userDoc.data() as UserDoc);
      }
    } catch (error) {
      reportError(error, { action: "backfill_author", level: "warning", extra: { authorId } });
    }
  });

  // Wait for all user data to be fetched
  await Promise.all(userFetchPromises);

  // Process each post (this part stays the same)
  logPosts.forEach((post) => {
    const authorId = post.author.id;
    const userData = userDataMap.get(authorId);
    const timezone = [post?.timezone, userData?.timezone].find(isValidTimeZone);

    const postMetadata: PostMetadata = {
      authorDisplayName: userData?.displayName || post.authorName || "Unknown User",
    };

    if (timezone) {
      postMetadata.postTimezone = timezone;
    }

    backfilledPosts[post.id] = postMetadata;
  });

  return backfilledPosts;
}
export { recomputeLedgerMonth } from "./ledger";
export { onLedgerSplitChanged } from "./split";
export { updateNoteSuggestions } from "./noteSuggestions";
export { checkLedgerImport, importLedgerEntries } from "./ledgerImport";
export {
  linkSublog,
  unlinkSublog,
  rebuildSublogsOnMemberChange,
  finishEndedSublogLinks,
} from "./sublogs";
export { deleteLog } from "./deleteLog";
export { leaveLog } from "./leaveLog";
export { deleteAccount } from "./deleteAccount";
export {
  adminLookupUser,
  adminGift,
  adminDeleteLog,
  adminDeleteAccount,
  adminCleanupList,
  adminCleanupDelete,
} from "./admin";
export { listCleanupCandidates } from "./accountCleanup";
export { rollQuietDay } from "./rollQuietDay";
export { checkInLedger, dailyCheckIn } from "./checkIn";
export { buddyLocalDay } from "./buddyLocal";
export { awardEarlyTesters } from "./awardEarlyTesters";
export { confirmNoSpendDay, confirmPastNoSpendDay } from "./noSpend";
export { notifyOnReaction } from "./notifyOnReaction";
export { notifyLogTimeline } from "./notifyLogTimeline";
export { mirrorProfile } from "./mirrorProfile";
export { mirrorShelf } from "./mirrorShelf";
export { mirrorFriendList } from "./mirrorFriendList";
export { requestFriend, respondFriend, removeFriend } from "./friends";
export {
  reportContent,
  blockUser,
  unblockUser,
  adminReportsList,
  adminReportDetail,
  adminResolveReport,
} from "./moderation";
export { friendsByActivity } from "./friendsByActivity";
export { getInviteCode, acceptInvite } from "./invites";
export { getFriendCode, lookupFriendCode } from "./friendCodes";
export { inviteFriendsToLog } from "./logInvites";
export { getLogInviteCode, previewLogInvite, joinLog } from "./logInviteLinks";
export { joinLedger } from "./ledgerJoin";
export { adminRemovedList, adminRestoreRemoved } from "./removedContent";
export { giftKnickKnack } from "./gifts";
export { getYearReview } from "./yearReview";
export { notifyYearReview } from "./yearReviewNotice";
export { awardSocialLogJoin } from "./awardSocialLogJoin";
export { revokeLogImageLinks } from "./revokeLogImageLinks";
export { syncLogMemberUids } from "./syncLogMemberUids";
export { scheduleEmailDigest, sendEmailDigests } from "./emailDigest";
export { emailUnsubscribe } from "./emailUnsubscribe";
export { sendPushOnNotification } from "./sendPush";
export { bookEveningReminder, sendEveningReminders } from "./eveningReminder";
export { bookSchedule, logScheduledEntries } from "./scheduledEntries";
export { closeGoals, stampGoalClose } from "./goals";
export {
  createCircle,
  inviteToCircle,
  previewCircleInvite,
  joinCircle,
  declineCircleInvite,
  leaveCircle,
  renameCircle,
} from "./circles";
export { circleSharesOnMonth, circleShareOnGoal } from "./circleProgress";
export { circlePhotoLanded, circlePhotoLinksOnLeave } from "./circlePhotos";
export {
  circleMessageNotice,
  circleMessageRemoved,
  circleEndedNotice,
  sendCircleCheckInReminders,
  clearEndedCircleTalk,
} from "./circleNotify";
export { ensureUserDoc } from "./ensureUserDoc";
