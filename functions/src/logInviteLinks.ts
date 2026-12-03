import { onCall, HttpsError } from "firebase-functions/v2/https";
import {
  DocumentReference,
  DocumentSnapshot,
  FieldValue,
  Firestore,
  getFirestore,
  Transaction,
} from "firebase-admin/firestore";
import { callerUserDoc, inbox } from "./friends";
import { newInviteCode } from "./invitesPlan";
import { logInviteNotificationId, memberIdsOf } from "./logInvitesPlan";
import {
  JoinFacts,
  joinPreview,
  joinState,
  parseCodeRequest,
  parseLogInviteRequest,
} from "./logInviteLinksPlan";
import { absoluteEndMs } from "./logTimeline";
import { rejectGuests } from "./confirmEmail";
import { blocksRef } from "./blocks";
import { withSentryCall } from "./sentry";

/**
 * A social log's invite link, /g/{logId}/join/{code} (see logInviteLinksPlan.ts). Joining
 * happens here, on the server, so the code (or an in-app invite) is what lets someone in;
 * the rules no longer let clients add themselves to a log.
 */

const invites = (db: Firestore) => db.collection("log_invites");

const hasEnded = (log: DocumentSnapshot): boolean => {
  const end = log.get("end") as { toMillis?: () => number } | undefined;
  return (
    absoluteEndMs({
      id: log.id,
      title: "",
      endWallClock: log.get("endWallClock") as string | undefined,
      endMs: end?.toMillis?.() ?? Infinity,
    }) < Date.now()
  );
};

/** Everything joinState needs, read in `tx` (all reads before any write). */
const readJoinFacts = async (
  db: Firestore,
  tx: Transaction,
  logRef: DocumentReference,
  me: DocumentSnapshot,
  code: string | undefined,
): Promise<{ log: DocumentSnapshot; facts: JoinFacts }> => {
  const [log, invite, inAppInvite] = await Promise.all([
    tx.get(logRef),
    code ? tx.get(invites(db).doc(code)) : Promise.resolve(null),
    tx.get(inbox(db, me.id).doc(logInviteNotificationId(logRef.id))),
  ]);
  const memberIds = memberIdsOf(log.get("members"));
  const max = log.get("max_participants");
  return {
    log,
    facts: {
      exists: log.exists && log.get("deleting") !== true,
      isMember: memberIds.includes(me.id),
      codeMatches: !!invite?.exists && invite.get("logId") === logRef.id,
      invitedInApp: inAppInvite.exists,
      ended: log.exists && hasEnded(log),
      memberCount: memberIds.length,
      maxParticipants: typeof max === "number" ? max : 0,
    },
  };
};

/**
 * The log's invite code, made on first ask, for any member to share. `{ reset: true }`
 * (the creator only) retires the old link for a new one.
 */
export const getLogInviteCode = onCall(
  withSentryCall("getLogInviteCode", async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Sign in first.");
    const req = parseCodeRequest(request.data);
    if (!req) throw new HttpsError("invalid-argument", "Expected { logId, reset? }.");
    const db = getFirestore();
    const me = await callerUserDoc(db, uid);
    const logRef = db.collection("log_groups").doc(req.logId);

    const code = await db.runTransaction(async (tx) => {
      const log = await tx.get(logRef);
      if (!log.exists || log.get("deleting") === true) {
        throw new HttpsError("not-found", "No such log.");
      }
      if (!memberIdsOf(log.get("members")).includes(me.id)) {
        throw new HttpsError("permission-denied", "Only members can share the invite link.");
      }
      if (req.reset && log.get("createdBy") !== uid) {
        throw new HttpsError("permission-denied", "Only the log's creator can reset its link.");
      }
      const current = await tx.get(invites(db).where("logId", "==", req.logId));
      if (!current.empty && !req.reset) return current.docs[0].id;
      for (const old of current.docs) tx.delete(old.ref);
      // 60 random bits: a clash is vanishingly unlikely, and tx.create fails loudly if so.
      const next = newInviteCode();
      tx.create(invites(db).doc(next), {
        logId: req.logId,
        createdBy: uid,
        createdAt: FieldValue.serverTimestamp(),
      });
      return next;
    });
    return { code };
  }),
);

/**
 * What the join page shows: the log's name and room, or only "invalid" for someone
 * without an invitation (a members-only log stays private to them).
 */
export const previewLogInvite = onCall(
  withSentryCall("previewLogInvite", async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Sign in first.");
    rejectGuests(request.auth);
    const req = parseLogInviteRequest(request.data);
    if (!req) throw new HttpsError("invalid-argument", "Expected { logId, code? }.");
    const db = getFirestore();
    const me = await callerUserDoc(db, uid);
    const logRef = db.collection("log_groups").doc(req.logId);
    return db.runTransaction(async (tx) => {
      const { log, facts } = await readJoinFacts(db, tx, logRef, me, req.code);
      return joinPreview(facts, (log.get("title") as string | undefined) ?? "");
    });
  }),
);

/**
 * Someone the log's creator has blocked can't join it, even with the link. Reads as a
 * dead link, so they can't tell why.
 */
const refuseIfCreatorBlocked = async (
  db: Firestore,
  logRef: DocumentReference,
  meId: string,
): Promise<void> => {
  const createdBy = (await logRef.get()).get("createdBy");
  if (typeof createdBy !== "string") return;
  const creator = await db.collection("users").where("userId", "==", createdBy).limit(1).get();
  if (creator.empty) return;
  if ((await blocksRef(db, creator.docs[0].id).doc(meId).get()).exists) {
    throw new HttpsError("not-found", "This invite link doesn't work.");
  }
};

/**
 * Join through an invite link or an in-app invite: you're added to `members` (and its
 * uid copy), the log goes on your list, and the in-app invite is cleared.
 */
export const joinLog = onCall(
  withSentryCall("joinLog", async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Sign in first.");
    rejectGuests(request.auth);
    const req = parseLogInviteRequest(request.data);
    if (!req) throw new HttpsError("invalid-argument", "Expected { logId, code? }.");
    const db = getFirestore();
    const me = await callerUserDoc(db, uid);
    const logRef = db.collection("log_groups").doc(req.logId);
    await refuseIfCreatorBlocked(db, logRef, me.id);

    return db.runTransaction(async (tx) => {
      const { log, facts } = await readJoinFacts(db, tx, logRef, me, req.code);
      const user = await tx.get(me.ref);
      const state = joinState(facts);
      if (state === "invalid") throw new HttpsError("not-found", "This invite link doesn't work.");
      if (state === "ended") {
        throw new HttpsError("failed-precondition", "This log has ended.", { reason: "ended" });
      }
      if (state === "full") {
        throw new HttpsError("failed-precondition", "This log is full.", { reason: "full" });
      }
      if (state === "open") {
        const members = (log.get("members") ?? []) as DocumentReference[];
        const memberUids = ((log.get("memberUids") ?? []) as string[]).filter((u) => u !== uid);
        tx.update(logRef, { members: [me.ref, ...members], memberUids: [uid, ...memberUids] });
      }
      const groups = (user.get("groups") ?? []) as unknown[];
      if (!groups.includes(req.logId)) {
        tx.update(me.ref, { groups: [req.logId, ...groups.filter((g) => g !== req.logId)] });
      }
      tx.delete(inbox(db, me.id).doc(logInviteNotificationId(req.logId)));
      return { state: state === "open" ? ("joined" as const) : ("member" as const) };
    });
  }),
);
