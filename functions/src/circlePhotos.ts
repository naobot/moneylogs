import { randomUUID } from "node:crypto";
import { onDocumentUpdated } from "firebase-functions/v2/firestore";
import { onObjectFinalized } from "firebase-functions/v2/storage";
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import {
  admitCirclePhoto,
  CIRCLE_PHOTO_PATH,
  circlePhotoPrefix,
  type CirclePhotoUsage,
  someoneLeft,
} from "./circlePlan";
import { reportError, withSentry } from "./sentry";

/**
 * Holds a circle's talk photos to their limits (circlePlan.ts MAX_CIRCLE_PHOTOS_PER_DAY,
 * MAX_CIRCLE_PHOTO_TOTAL_BYTES) as each lands: storage.rules weighs a file but can't count
 * them, so someone calling Storage directly could otherwise fill the bucket the logs'
 * photos share. One over a limit is deleted; its message, if any, shows it as unavailable.
 * It fails closed: a photo whose tally can't be taken (a burst of uploads fighting over
 * the circle's total) is deleted too, so a flood can't slip past by jamming the count.
 * The app sends one photo per message, so people using it won't meet that.
 * Anything not a talk photo is left to its own trigger (processUploadedImage).
 */
export const circlePhotoLanded = onObjectFinalized(
  withSentry("circlePhotoLanded", async (event) => {
    const path = event.data.name;
    if (!path || !CIRCLE_PHOTO_PATH.test(path)) return;
    const [, circleId, uid] = path.split("/");
    const size = Number(event.data.size) || 0;
    const day = new Date().toISOString().slice(0, 10);
    const db = getFirestore();
    const usage = db.collection("circles").doc(circleId).collection("photoUsage");
    const tally = db.runTransaction(async (tx) => {
      const [mine, total] = await Promise.all([tx.get(usage.doc(uid)), tx.get(usage.doc("total"))]);
      const admitted = admitCirclePhoto(
        mine.data() as CirclePhotoUsage | undefined,
        total.data() as CirclePhotoUsage | undefined,
        size,
        day,
      );
      if (admitted.ok) {
        tx.set(usage.doc(uid), admitted.mine);
        tx.set(usage.doc("total"), { bytes: admitted.bytes });
      }
      return admitted.ok;
    });
    const ok = await tally.catch((error: unknown) => {
      reportError(error, { action: "circle_photo_tally", level: "warning", extra: { path } });
      return false;
    });
    if (!ok) {
      await getStorage().bucket(event.data.bucket).file(path).delete({ ignoreNotFound: true });
    }
  }),
);

/**
 * New download tokens for every photo in a circle's talk, so a link anyone minted while in
 * it (getDownloadURL: the app itself never does, it loads them through the rules) stops
 * working. Goes through every file whatever fails; returns how many failed. Production
 * replaces an object's tokens with the value set here. The emulator only adds to them
 * (firebase-tools setDownloadTokensFromCustomMetadata), so a revoke can't be seen there.
 */
export const rotateCirclePhotoTokens = async (circleId: string): Promise<number> => {
  const [files] = await getStorage()
    .bucket()
    .getFiles({ prefix: circlePhotoPrefix(circleId) });
  let failures = 0;
  // A few at a time: a long talk can hold many photos.
  for (let i = 0; i < files.length; i += 20) {
    await Promise.all(
      files.slice(i, i + 20).map(async (file) => {
        try {
          await file.setMetadata({ metadata: { firebaseStorageDownloadTokens: randomUUID() } });
        } catch (error) {
          // Gone already: nothing left to open.
          if ((error as { code?: number })?.code === 404) return;
          failures++;
          reportError(error, {
            action: "revoke_circle_photo_link",
            level: "warning",
            extra: { path: file.name },
          });
        }
      }),
    );
  }
  return failures;
};

/**
 * When anyone leaves a circle (leaveCircle, or account deletion), take back every link to
 * its photos they may have kept. Retried until every photo is done, as
 * revokeLogImageLinks is for logs: a link left live would still open it. A circle left
 * empty is deleted with its photos instead (removeFromCircle).
 */
export const circlePhotoLinksOnLeave = onDocumentUpdated(
  { document: "circles/{circleId}", retry: true },
  withSentry("circlePhotoLinksOnLeave", async (event) => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!after || !someoneLeft(before?.memberUids, after.memberUids)) return;
    const { circleId } = event.params;
    const failures = await rotateCirclePhotoTokens(circleId);
    // Throwing makes the platform run this again; every step is safe to repeat.
    if (failures) {
      throw new Error(`Couldn't revoke ${failures} photo link(s) for circle ${circleId}`);
    }
  }),
);
