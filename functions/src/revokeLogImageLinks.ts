import { randomUUID } from "node:crypto";
import { onDocumentUpdated } from "firebase-functions/v2/firestore";
import { getFirestore } from "firebase-admin/firestore";
import { getDownloadURL, getStorage } from "firebase-admin/storage";
import { downloadTokensOf, rewritePost } from "./logImageLinksPlan";
import { visibilityNarrowed } from "./logVisibilityPlan";
import { reportError, withSentry } from "./sentry";

/**
 * When a log becomes more private (link → signed in → members), take back the image
 * links people outside it may already have. A download link works by its token alone,
 * whatever storage.rules say, so each of the log's images (inline and processed) gets a
 * new token, any image from before tokens were used stops being public, and the log's
 * posts are rewritten to the new links. Anyone still allowed in gets those through the
 * posts; an old link stops working. (A copy someone already saved can't be taken back.)
 */
export const revokeLogImageLinks = onDocumentUpdated(
  "log_groups/{groupId}",
  withSentry("revokeLogImageLinks", async (event) => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!after || after.deleting === true) return;
    if (!visibilityNarrowed(before?.visibility, after.visibility)) return;

    const { groupId } = event.params;
    const bucket = getStorage().bucket();
    const replacements = new Map<string, string>();

    for (const prefix of [`inline/${groupId}/`, `images/${groupId}/`]) {
      const [files] = await bucket.getFiles({ prefix });
      for (const file of files) {
        const [meta] = await file.getMetadata();
        const next = randomUUID();
        await file.setMetadata({ metadata: { firebaseStorageDownloadTokens: next } });
        for (const old of downloadTokensOf(meta.metadata)) replacements.set(old, next);
        if (prefix.startsWith("images/")) {
          // Processed before token links: a public object at a plain URL.
          replacements.set(
            `https://storage.googleapis.com/${bucket.name}/${file.name}`,
            await getDownloadURL(file),
          );
          await file.makePrivate().catch((error) =>
            reportError(error, {
              action: "revoke_public_image",
              level: "warning",
              extra: { path: file.name },
            }),
          );
        }
      }
    }
    if (!replacements.size) return;

    const db = getFirestore();
    const posts = await db
      .collection("log_posts")
      .where("group", "==", event.data!.after.ref)
      .get();
    const bulk = db.bulkWriter();
    for (const post of posts.docs) {
      const update = rewritePost(post.data(), replacements);
      if (update) void bulk.update(post.ref, update);
    }
    await bulk.close();
  }),
);
