import { randomUUID } from "node:crypto";
import { onDocumentUpdated } from "firebase-functions/v2/firestore";
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { visibilityNarrowed } from "./logVisibilityPlan";
import { reportError, withSentry } from "./sentry";

/**
 * Give each of a log's images (inline and processed) a new download token, so links
 * handed out earlier stop working, and make any image from before token links stop
 * being a public object. Safe to repeat. Returns how many files couldn't be done.
 *
 * Posts aren't touched: the app looks each image's link up fresh by its path
 * (src/hooks/useStorageUrl.ts), and storage.rules decide who gets one. A copy someone
 * already saved can't be taken back.
 */
export const rotateLogImageTokens = async (groupId: string): Promise<number> => {
  const bucket = getStorage().bucket();
  let failures = 0;
  for (const prefix of [`inline/${groupId}/`, `images/${groupId}/`]) {
    const [files] = await bucket.getFiles({ prefix });
    for (const file of files) {
      try {
        await file.setMetadata({ metadata: { firebaseStorageDownloadTokens: randomUUID() } });
        // Processed before token links: a public object at a plain URL. Inline images
        // were never public objects.
        if (prefix.startsWith("images/")) await file.makePrivate();
      } catch (error) {
        failures++;
        reportError(error, {
          action: "revoke_image_link",
          level: "warning",
          extra: { path: file.name },
        });
      }
    }
  }
  return failures;
};

/**
 * Whether revoking is switched on: `config/app.revokeImageLinks`. Native builds carry
 * their own code, and one from before the app looked image links up by path would only
 * have the saved (now revoked) links, so members on it would lose the log's photos.
 * Switch it on once `minNativeVersion` is a build with useStorageUrl, then run
 * scripts/revoke-private-image-links.ts for logs made private before that.
 */
export const imageLinkRevocationOn = async (): Promise<boolean> =>
  (await getFirestore().collection("config").doc("app").get()).get("revokeImageLinks") === true;

/**
 * When a log becomes more private (link → signed in → members), take back the image
 * links people outside it may already have: a download link works by its token alone,
 * whatever storage.rules say. Retried until every image is done, since a legacy image
 * left public would still be readable.
 */
export const revokeLogImageLinks = onDocumentUpdated(
  { document: "log_groups/{groupId}", retry: true },
  withSentry("revokeLogImageLinks", async (event) => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!after || after.deleting === true) return;
    if (!visibilityNarrowed(before?.visibility, after.visibility)) return;
    if (!(await imageLinkRevocationOn())) return;

    const { groupId } = event.params;
    const failures = await rotateLogImageTokens(groupId);
    // Throwing makes the platform run this again; every step is safe to repeat.
    if (failures) {
      throw new Error(`Couldn't revoke ${failures} image link(s) for log ${groupId}`);
    }
  }),
);
