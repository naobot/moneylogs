import { onCall, HttpsError } from "firebase-functions/v2/https";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { callerUserDoc } from "./friends";
import { newFriendCode, parseFriendCode } from "./friendCodesPlan";
import { parseReset } from "./invitesPlan";
import { withSentryCall } from "./sentry";
import { requireConfirmedEmail } from "./confirmEmail";
import { isBlockedEitherWay } from "./blocks";

/**
 * Friend codes (friendCodesPlan.ts): friend_codes/{code} → { userDocId } is closed to
 * clients; the owner's current code is also kept on their user doc (friendCode) so it can
 * be handed back or replaced. Finding someone by code only says who it is: the friend
 * request itself is the ordinary requestFriend call.
 */

/** Your friend code, made on first ask. `{ reset: true }` retires the old one for a new one. */
export const getFriendCode = onCall(
  withSentryCall("getFriendCode", async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Sign in first.");
    await requireConfirmedEmail(request.auth);
    const reset = parseReset(request.data);
    const db = getFirestore();
    const me = await callerUserDoc(db, uid);

    const code = await db.runTransaction(async (tx) => {
      const user = await tx.get(me.ref);
      const current = user.get("friendCode") as string | undefined;
      if (current) {
        // Only trust it if friend_codes/ still agrees (e.g. it wasn't hand-edited), and
        // only ever retire an entry that's really theirs.
        const entry = await tx.get(db.collection("friend_codes").doc(current));
        const theirs = entry.exists && entry.get("userDocId") === me.id;
        if (theirs && !reset) return current;
        if (theirs) tx.delete(entry.ref);
      }
      // 40 random bits over a few thousand people: a clash is very unlikely, and
      // tx.create fails loudly (the client retries) if one ever happens.
      const next = newFriendCode();
      tx.create(db.collection("friend_codes").doc(next), {
        userDocId: me.id,
        createdAt: FieldValue.serverTimestamp(),
      });
      tx.update(me.ref, { friendCode: next });
      return next;
    });
    return { code };
  }),
);

/**
 * Who a friend code belongs to, so the app can show their profile before you send a
 * request. Unknown, reset, or blocked either way all look the same: not found. Needs a
 * confirmed email, like the request it leads to.
 */
export const lookupFriendCode = onCall(
  withSentryCall("lookupFriendCode", async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Sign in first.");
    await requireConfirmedEmail(request.auth);
    const code = parseFriendCode(request.data);
    if (!code) throw new HttpsError("invalid-argument", "Expected { code }.");
    const db = getFirestore();

    const entry = await db.collection("friend_codes").doc(code).get();
    const userDocId = entry.get("userDocId") as string | undefined;
    if (!entry.exists || !userDocId) throw new HttpsError("not-found", "No such code.");

    const me = await callerUserDoc(db, uid);
    if (me.id === userDocId) return { userDocId, self: true };
    const other = await db.collection("users").doc(userDocId).get();
    if (!other.exists || other.get("friendCode") !== code) {
      throw new HttpsError("not-found", "No such code.");
    }
    if (await isBlockedEitherWay(db, me.id, userDocId)) {
      throw new HttpsError("not-found", "No such code.");
    }
    return { userDocId, self: false };
  }),
);
