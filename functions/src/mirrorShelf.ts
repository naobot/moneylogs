import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { newlyKept, sameShelf, ShelfFind, ShelfItem, shelfOf } from "./shelf";
import { withSentry } from "./sentry";

/**
 * Keep shelves/{userDocId} in step with users/{id}/knickknacks: a find kept (seen),
 * gifted away or received changes what the shelf shows. Recomputed from all of the
 * person's finds, so it's idempotent. Only writes when the shelf actually changes, so
 * a second copy of something you already have never touches it.
 *
 * Also adds anything newly kept to users/{id}.knickKnacksKept, the owner's private list
 * of every item they've ever kept: giving a knick-knack away deletes the find, and the
 * drawer's collection view still shows it as had once. giftKnickKnack also records the
 * item in its own transaction, in case it's given away before this runs.
 */
export const mirrorShelf = onDocumentWritten(
  "users/{userDocId}/knickknacks/{findId}",
  withSentry("mirrorShelf", async (event) => {
    const { userDocId } = event.params;
    const db = getFirestore();
    const userRef = db.collection("users").doc(userDocId);
    const shelfRef = db.collection("shelves").doc(userDocId);

    const [user, finds, shelf] = await Promise.all([
      userRef.get(),
      userRef.collection("knickknacks").where("seenAt", "!=", null).get(),
      shelfRef.get(),
    ]);
    // Account deletion removes finds one by one: don't leave a shelf behind.
    if (!user.exists) {
      await shelfRef.delete();
      return;
    }

    const items = shelfOf(finds.docs.map((d) => d.data() as ShelfFind));
    const added = newlyKept(user.get("knickKnacksKept"), items);
    if (added.length) {
      await userRef.update({ knickKnacksKept: FieldValue.arrayUnion(...added) });
    }
    const current = (shelf.get("items") ?? []) as ShelfItem[];
    if (shelf.exists && sameShelf(current, items)) return;
    await shelfRef.set({ items, updatedAt: FieldValue.serverTimestamp() });
  }),
);
