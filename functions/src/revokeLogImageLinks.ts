import { randomUUID } from "node:crypto";
import { onDocumentUpdated } from "firebase-functions/v2/firestore";
import { getStorage } from "firebase-admin/storage";
import { visibilityNarrowed } from "./logVisibilityPlan";
import { reportError, withSentry } from "./sentry";

/**
 * When a log becomes more private (link → signed in → members), take back the image
 * links people outside it may already have. A download link works by its token alone,
 * whatever storage.rules say, so each of the log's images (inline and processed) gets a
 * new token, and any image from before token links stops being a public object.
 *
 * Posts aren't touched: the app looks each image's link up fresh by its path
 * (src/components/StorageImage.tsx), and storage.rules decide who gets one. So edits,
 * drafts and overlapping changes can't end up holding a dead link, and running again
 * (a retry, or two changes close together) only hands out yet another token. A copy
 * someone already saved can't be taken back.
 *
 * Retried until it succeeds: a legacy image left public would still be readable.
 */
export const revokeLogImageLinks = onDocumentUpdated(
  { document: "log_groups/{groupId}", retry: true },
  withSentry("revokeLogImageLinks", async (event) => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!after || after.deleting === true) return;
    if (!visibilityNarrowed(before?.visibility, after.visibility)) return;

    const { groupId } = event.params;
    const bucket = getStorage().bucket();
    const failures: unknown[] = [];

    for (const prefix of [`inline/${groupId}/`, `images/${groupId}/`]) {
      const [files] = await bucket.getFiles({ prefix });
      for (const file of files) {
        try {
          await file.setMetadata({ metadata: { firebaseStorageDownloadTokens: randomUUID() } });
          // Processed before token links: a public object at a plain URL. Inline images
          // were never public objects.
          if (prefix.startsWith("images/")) await file.makePrivate();
        } catch (error) {
          failures.push(error);
          reportError(error, {
            action: "revoke_image_link",
            level: "warning",
            extra: { path: file.name },
          });
        }
      }
    }
    // Throwing makes the platform run this again; every step above is safe to repeat.
    if (failures.length) {
      throw new Error(`Couldn't revoke ${failures.length} image link(s) for log ${groupId}`);
    }
  }),
);
