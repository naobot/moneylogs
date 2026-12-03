import { onCall, HttpsError } from "firebase-functions/v2/https";
import { DocumentReference, getFirestore } from "firebase-admin/firestore";
import { callerUserDoc } from "./friends";
import { rejectGuests } from "./confirmEmail";
import { blockedByAMember } from "./blocks";
import { memberIdsOf } from "./logInvitesPlan";
import { ledgerJoinState, parseJoinLedgerRequest } from "./ledgerJoinPlan";
import { withSentryCall } from "./sentry";

/**
 * Join a financial log through its invite link (/l/{ledgerId}/invite). Done here, not by
 * a client write, so that someone a member has blocked can be turned away: the rules
 * can't look through every member's blocks. A refusal reads the same as a dead link.
 */
export const joinLedger = onCall(
  withSentryCall("joinLedger", async (request) => {
    rejectGuests(request.auth);
    const uid = request.auth!.uid;
    const req = parseJoinLedgerRequest(request.data);
    if (!req) throw new HttpsError("invalid-argument", "Expected { ledgerId }.");
    const db = getFirestore();
    const me = await callerUserDoc(db, uid);
    const ledgerRef = db.collection("ledgers").doc(req.ledgerId);
    const gone = () => new HttpsError("not-found", "This invite link doesn't work.");

    return db.runTransaction(async (tx) => {
      const ledger = await tx.get(ledgerRef);
      // In the transaction, so a member blocking you mid-join still turns you away.
      if (await blockedByAMember(db, me.id, memberIdsOf(ledger.get("members")), tx)) throw gone();
      const title = (ledger.get("title") as string | undefined) ?? "";
      const state = ledgerJoinState(ledger.data(), uid);
      if (state === "gone") throw gone();
      if (state === "full") {
        throw new HttpsError("failed-precondition", "This log is full.", { reason: "full" });
      }
      if (state === "open") {
        const members = (ledger.get("members") ?? []) as DocumentReference[];
        const memberUids = (ledger.get("memberUids") ?? []) as string[];
        // Joins append: the rules and creatorUid() treat memberUids[0] as the creator.
        tx.update(ledgerRef, { members: [...members, me.ref], memberUids: [...memberUids, uid] });
      }
      return { state: state === "open" ? ("joined" as const) : ("member" as const), title };
    });
  }),
);
