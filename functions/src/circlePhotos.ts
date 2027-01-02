import { onObjectFinalized } from "firebase-functions/v2/storage";
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { admitCirclePhoto, CIRCLE_PHOTO_PATH, type CirclePhotoUsage } from "./circlePlan";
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
