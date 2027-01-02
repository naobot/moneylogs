import { onCall, HttpsError } from "firebase-functions/v2/https";
import {
  DocumentReference,
  DocumentSnapshot,
  FieldValue,
  Firestore,
  getFirestore,
  Query,
  Transaction,
} from "firebase-admin/firestore";
import { callerUserDoc } from "./friends";
import { pairId } from "./friendsPlan";
import { planInvites, SkipReason } from "./logInvitesPlan";
import { blockedByAMember, blockedEitherWayAmong } from "./blocks";
import { requireConfirmedEmail } from "./confirmEmail";
import { reportError, withSentryCall } from "./sentry";
import { dayIn } from "./knickknacks";
import { deleteTreeRootLast } from "./deleteTree";
import { deleteCircleInvites, deleteCirclePhotos, revokeCirclePhotoLinks } from "./circleNotify";
import { MAX_OPEN_GOALS } from "./goalPlan";
import {
  CircleDoc,
  CircleError,
  CircleGoalChoice,
  CircleGoalInput,
  CircleInput,
  circleGoal,
  goalCircleIds,
  joinError,
  linkError,
  MAX_CIRCLE_MEMBERS,
  MAX_OPEN_CIRCLES,
  openCircleCount,
  parseCircleInvite,
  parseCircleRef,
  parseCreateCircle,
  parseJoinCircle,
  parseRenameCircle,
  validateCircle,
  validateCircleGoal,
  circleInviteNotificationId,
} from "./circlePlan";

/**
 * Goal circles (circlePlan.ts has the model). Circles, their members and invites are
 * written only here; members write messages themselves, under the rules.
 *
 * Someone brings a goal they have (with exactly the circle's days) or a new one. The goal
 * lists its circles in `circleIds`, and carries `circleLedgerId` (its log's id, which the
 * progress mirror finds it by: circleProgress.ts) while it's in any; both are set here,
 * and leaving takes the circle out (and `circleLedgerId` with the last one).
 *
 * An invite is circles/{id}/circleInvites/{userDocId}, which its invitee may read (the
 * app lists theirs with a collection-group query on uid). Joining needs one.
 */

const circles = (db: Firestore) => db.collection("circles");
const membersOf = (ref: DocumentReference) => ref.collection("members");
const invitesOf = (ref: DocumentReference) => ref.collection("circleInvites");
const inviteNotification = (db: Firestore, userDocId: string, circleId: string) =>
  db
    .collection("users")
    .doc(userDocId)
    .collection("notifications")
    .doc(circleInviteNotificationId(circleId));
const goalsOf = (db: Firestore, userDocId: string) =>
  db.collection("users").doc(userDocId).collection("goals");

const MESSAGES: Record<CircleError, string> = {
  ledger: "Pick one of your logs.",
  currency: "Pick a currency.",
  categories: "Pick up to 30 categories.",
  keyword: "That keyword can't be searched for.",
  period: "Those dates don't work for a circle.",
  start: "A circle can't start before this month.",
  length: "A circle runs for a year at most, starting within two.",
  amount: "Set an amount to stay under.",
  percent: "Set a percentage.",
  relative: "A percentage needs a whole month, quarter or year.",
  title: "Give the circle a name, up to 40 characters.",
  rhythm: "Pick daily or a day of the week.",
  ended: "This circle can't be joined any more.",
  full: `A circle holds ${MAX_CIRCLE_MEMBERS} people at most.`,
  tooMany: `You can be in ${MAX_OPEN_CIRCLES} circles at a time.`,
  goalGone: "That goal has ended or gone. Pick another, or make a new one.",
  goalDays: "That goal's days aren't the circle's. Pick one with the same days.",
  goalLinked: "That goal is in this circle already.",
};

const refuse = (error: CircleError): never => {
  throw new HttpsError(
    error === "ended" ||
      error === "full" ||
      error === "tooMany" ||
      error === "goalGone" ||
      error === "goalLinked"
      ? "failed-precondition"
      : "invalid-argument",
    MESSAGES[error],
    { reason: error },
  );
};

const today = (me: DocumentSnapshot) => dayIn(Date.now(), me.get("timezone"));

const signedInCaller = async (auth: { uid?: string } | undefined) => {
  const uid = auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Sign in first.");
  return { uid, me: await callerUserDoc(getFirestore(), uid) };
};

const circleData = (snap: DocumentSnapshot): CircleDoc | null =>
  snap.exists ? (snap.data() as CircleDoc) : null;

/** The goal someone brings, as checkMember found it. */
type Brought =
  | { kind: "new"; ref: DocumentReference; goal: CircleGoalInput }
  | {
      kind: "existing";
      ref: DocumentReference;
      ledgerId: string;
      /** The circles it's in already, a legacy single circleId included. */
      circleIds: string[];
    };

/**
 * Checks shared by creating and joining: the goal is good for these days (a new one by
 * the goal rules, one of theirs by having exactly the circle's days), it's on a log the
 * person is in, and they have room for another circle (and, for a new goal, another
 * goal). Reads go through `tx` when given, so a join commits only on what it checked.
 */
const checkMember = async (
  db: Firestore,
  me: DocumentSnapshot,
  uid: string,
  choice: CircleGoalChoice,
  circle: Pick<CircleInput, "period"> & { id: string | null },
  { joining, tx }: { joining: boolean; tx?: Transaction },
): Promise<Brought> => {
  const day = today(me);
  const get = (q: Query) => (tx ? tx.get(q) : q.get());
  const getDoc = (ref: DocumentReference) => (tx ? tx.get(ref) : ref.get());

  let brought: Brought;
  if (choice.kind === "new") {
    const error = validateCircleGoal(choice.goal, circle.period, day, { joining });
    if (error) refuse(error);
    brought = { kind: "new", ref: goalsOf(db, me.id).doc(), goal: choice.goal };
  } else {
    const ref = goalsOf(db, me.id).doc(choice.goalId);
    const snap = await getDoc(ref);
    const error = linkError(snap.exists ? snap.data()! : null, circle.id, circle.period);
    if (error) refuse(error);
    brought = {
      kind: "existing",
      ref,
      ledgerId: String(snap.get("ledgerId")),
      circleIds: goalCircleIds(snap.data() ?? {}),
    };
  }
  const ledgerId = brought.kind === "new" ? brought.goal.ledgerId : brought.ledgerId;

  const ledgerRef = db.collection("ledgers").doc(ledgerId);
  const [ledger, goals, mine] = await Promise.all([
    getDoc(ledgerRef),
    brought.kind === "new" ? get(goalsOf(db, me.id)) : null,
    get(circles(db).where("memberUids", "array-contains", uid)),
  ]);
  const ledgerMembers = ledger.get("memberUids");
  if (
    !ledger.exists ||
    ledger.get("deleting") ||
    !Array.isArray(ledgerMembers) ||
    !ledgerMembers.includes(uid)
  ) {
    refuse("ledger");
  }
  if (goals && goals.docs.filter((g) => !g.get("result")).length >= MAX_OPEN_GOALS) {
    throw new HttpsError("failed-precondition", `You can have ${MAX_OPEN_GOALS} open goals.`, {
      reason: "goals",
    });
  }
  const periods = mine.docs.map((c) => (c.get("period") ?? { end: "" }) as { end: string });
  if (openCircleCount(periods, day) >= MAX_OPEN_CIRCLES) refuse("tooMany");
  return brought;
};

/** Writes the goal someone brings into `circleId`: a new one, or theirs with the circle added. */
type Writes = {
  set: (ref: DocumentReference, data: FirebaseFirestore.DocumentData) => unknown;
  update: (
    ref: DocumentReference,
    data: FirebaseFirestore.UpdateData<FirebaseFirestore.DocumentData>,
  ) => unknown;
};

const bringGoal = (
  write: Writes,
  brought: Brought,
  circleId: string,
  period: CircleInput["period"],
) => {
  if (brought.kind === "new") {
    write.set(brought.ref, {
      ...circleGoal(brought.goal, period),
      circleIds: [circleId],
      circleLedgerId: brought.goal.ledgerId,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  } else {
    // Not updatedAt: the goal's own settings are as they were. The circles it's in carry
    // over, a goal from before circleIds included: its one circleId moves into the list
    // (arrayUnion alone would start the list with only the new circle, and goalCircleIds
    // would then read past circleId, so that circle would stop hearing how it's going).
    write.update(brought.ref, {
      circleIds: FieldValue.arrayUnion(...brought.circleIds, circleId),
      circleId: FieldValue.delete(),
      circleLedgerId: brought.ledgerId,
    });
  }
};

/** Of `ids`, the accepted friends of `meId` with no block either way. */
const acceptedFriends = async (
  db: Firestore,
  meId: string,
  ids: readonly string[],
): Promise<Set<string>> => {
  if (!ids.length) return new Set();
  const pairs = await db.getAll(
    ...ids.map((id) => db.collection("friendships").doc(pairId(meId, id))),
  );
  const blocked = await blockedEitherWayAmong(db, meId, ids);
  return new Set(
    pairs
      .filter((p) => p.exists && p.get("status") === "accepted")
      .map((p) => (p.get("users") as string[]).find((id) => id !== meId))
      .filter((id): id is string => !!id && !blocked.has(id)),
  );
};

/**
 * Invites friends of `me` who aren't in the circle yet. Inviting someone again replaces
 * their invite. Room isn't kept for invites: joining turns people away once it's full.
 */
const sendInvites = async (
  db: Firestore,
  circleRef: DocumentReference,
  circle: Pick<CircleDoc, "title" | "members">,
  me: DocumentSnapshot,
  friendIds: readonly string[],
): Promise<{ invited: string[]; skipped: Array<{ id: string; reason: SkipReason }> }> => {
  if (!friendIds.length) return { invited: [], skipped: [] };
  const plan = planInvites({
    inviterId: me.id,
    friendIds,
    memberIds: circle.members,
    acceptedFriendIds: await acceptedFriends(db, me.id, friendIds),
  });
  const friends = plan.invite.length
    ? await db.getAll(...plan.invite.map((id) => db.collection("users").doc(id)))
    : [];
  const batch = db.batch();
  const invited: string[] = [];
  for (const friend of friends) {
    const uid = friend.get("userId");
    if (!friend.exists || typeof uid !== "string") continue;
    invited.push(friend.id);
    const invitedByName = (me.get("displayName") as string | undefined) ?? "someone";
    batch.set(invitesOf(circleRef).doc(friend.id), {
      userDocId: friend.id,
      uid,
      circleId: circleRef.id,
      title: circle.title,
      invitedBy: me.id,
      invitedByName,
      createdAt: FieldValue.serverTimestamp(),
    });
    // One per circle in their inbox: inviting again replaces it (and doesn't push again).
    batch.set(inviteNotification(db, friend.id, circleRef.id), {
      type: "circle_invite",
      groupId: circleRef.id,
      groupName: circle.title,
      actorId: me.id,
      actorName: invitedByName,
      createdAt: FieldValue.serverTimestamp(),
      readAt: null,
    });
  }
  await batch.commit();
  return { invited, skipped: plan.skipped };
};

/**
 * Start a circle: its name, days and rhythm, with the creator's own goal and label, and
 * invites for any friends named. Returns the new circle's and goal's ids.
 */
export const createCircle = onCall(
  withSentryCall("createCircle", async (request) => {
    await requireConfirmedEmail(request.auth);
    const req = parseCreateCircle(request.data);
    if (!req) throw new HttpsError("invalid-argument", "That circle isn't complete.");
    const db = getFirestore();
    const { uid, me } = await signedInCaller(request.auth);
    const circleError = validateCircle(req.circle, today(me));
    if (circleError) refuse(circleError);
    const circleRef = circles(db).doc();
    const doc: CircleDoc = {
      ...req.circle,
      memberUids: [uid],
      members: [me.id],
      createdBy: me.id,
      talkKept: true,
    };
    // One transaction, as joining: a goal of theirs is checked (open, the same days) and
    // linked on what was read, so one that closes meanwhile can't come in after its
    // outcome was written to its other circles (this one would never hear how it went).
    const goalId = await db.runTransaction(async (tx) => {
      const brought = await checkMember(
        db,
        me,
        uid,
        req.goal,
        { ...req.circle, id: null },
        { joining: false, tx },
      );
      tx.set(circleRef, { ...doc, createdAt: FieldValue.serverTimestamp() });
      bringGoal(
        { set: (r, d) => tx.set(r, d), update: (r, d) => tx.update(r, d) },
        brought,
        circleRef.id,
        req.circle.period,
      );
      tx.set(membersOf(circleRef).doc(me.id), {
        userDocId: me.id,
        uid,
        label: req.label,
        goalId: brought.ref.id,
        share: null,
        joinedAt: FieldValue.serverTimestamp(),
      });
      return brought.ref.id;
    });

    const { invited, skipped } = await sendInvites(db, circleRef, doc, me, req.friendIds);
    return { circleId: circleRef.id, goalId, invited, skipped };
  }),
);

/** Invite more friends into a circle you're in, while it's open and has room. */
export const inviteToCircle = onCall(
  withSentryCall("inviteToCircle", async (request) => {
    await requireConfirmedEmail(request.auth);
    const req = parseCircleInvite(request.data);
    if (!req) throw new HttpsError("invalid-argument", "Expected { circleId, friendIds }.");
    const db = getFirestore();
    const { me } = await signedInCaller(request.auth);
    const circleRef = circles(db).doc(req.circleId);
    const circle = circleData(await circleRef.get());
    if (!circle || !circle.members.includes(me.id)) {
      throw new HttpsError("permission-denied", "Only people in a circle can invite to it.");
    }
    if (circle.period.end < today(me)) refuse("ended");
    if (circle.members.length >= MAX_CIRCLE_MEMBERS) refuse("full");
    return sendInvites(db, circleRef, circle, me, req.friendIds);
  }),
);

/**
 * What an invite shows before joining: the circle's name, days and rhythm, who invited you,
 * and its members' names and labels. Not anyone's share: that's for members.
 */
export const previewCircleInvite = onCall(
  withSentryCall("previewCircleInvite", async (request) => {
    const req = parseCircleRef(request.data);
    if (!req) throw new HttpsError("invalid-argument", "Expected { circleId }.");
    const db = getFirestore();
    const { me } = await signedInCaller(request.auth);
    const circleRef = circles(db).doc(req.circleId);
    const [snap, invite] = await Promise.all([
      circleRef.get(),
      invitesOf(circleRef).doc(me.id).get(),
    ]);
    const circle = circleData(snap);
    if (!circle || !invite.exists) throw new HttpsError("not-found", "This invite has gone.");
    const [members, users] = await Promise.all([
      membersOf(circleRef).get(),
      db.getAll(...circle.members.map((id) => db.collection("users").doc(id))),
    ]);
    const labels = new Map(members.docs.map((m) => [m.id, m.get("label") as string]));
    return {
      title: circle.title,
      period: circle.period,
      rhythm: circle.rhythm,
      weekday: circle.weekday ?? null,
      invitedBy: invite.get("invitedBy"),
      invitedByName: invite.get("invitedByName"),
      members: users
        .filter((u) => u.exists)
        .map((u) => ({
          userDocId: u.id,
          name: (u.get("displayName") as string | undefined) ?? "",
          label: labels.get(u.id) ?? "",
        })),
      joinError: joinError(circle.period, today(me)),
    };
  }),
);

/** Join a circle you're invited to, bringing a goal of your own for its days. */
export const joinCircle = onCall(
  withSentryCall("joinCircle", async (request) => {
    await requireConfirmedEmail(request.auth);
    const req = parseJoinCircle(request.data);
    if (!req) {
      throw new HttpsError("invalid-argument", "Expected { circleId, goal or goalId, label }.");
    }
    const db = getFirestore();
    const { uid, me } = await signedInCaller(request.auth);
    const circleRef = circles(db).doc(req.circleId);
    const inviteRef = invitesOf(circleRef).doc(me.id);

    const goalId = await db.runTransaction(async (tx) => {
      const [snap, invite] = await Promise.all([tx.get(circleRef), tx.get(inviteRef)]);
      const circle = circleData(snap);
      if (!circle || !invite.exists) throw new HttpsError("not-found", "This invite has gone.");
      if (circle.members.includes(me.id)) {
        throw new HttpsError("already-exists", "You're already in this circle.");
      }
      const notJoinable = joinError(circle.period, today(me));
      if (notJoinable) refuse(notJoinable);
      if (circle.members.length >= MAX_CIRCLE_MEMBERS) refuse("full");
      // Blocking promises the blocked person can't join you anywhere; answer as if the
      // invite had gone, so they can't tell.
      if (await blockedByAMember(db, me.id, circle.members, tx)) {
        throw new HttpsError("not-found", "This invite has gone.");
      }
      const brought = await checkMember(
        db,
        me,
        uid,
        req.goal,
        { period: circle.period, id: circleRef.id },
        { joining: true, tx },
      );

      bringGoal(
        { set: (r, d) => tx.set(r, d), update: (r, d) => tx.update(r, d) },
        brought,
        circleRef.id,
        circle.period,
      );
      tx.set(membersOf(circleRef).doc(me.id), {
        userDocId: me.id,
        uid,
        label: req.label,
        goalId: brought.ref.id,
        share: null,
        joinedAt: FieldValue.serverTimestamp(),
      });
      tx.update(circleRef, {
        members: [...circle.members, me.id],
        memberUids: [...circle.memberUids, uid],
      });
      tx.delete(inviteRef);
      tx.delete(inviteNotification(db, me.id, circleRef.id));
      return brought.ref.id;
    });
    return { circleId: circleRef.id, goalId };
  }),
);

/** Turn down an invite: it's removed, and nobody is told. */
export const declineCircleInvite = onCall(
  withSentryCall("declineCircleInvite", async (request) => {
    const req = parseCircleRef(request.data);
    if (!req) throw new HttpsError("invalid-argument", "Expected { circleId }.");
    const db = getFirestore();
    const { me } = await signedInCaller(request.auth);
    const batch = db.batch();
    batch.delete(invitesOf(circles(db).doc(req.circleId)).doc(me.id));
    batch.delete(inviteNotification(db, me.id, req.circleId));
    await batch.commit();
    return { ok: true };
  }),
);

/**
 * Takes people out of a circle: their member docs go, and their goals leave it (a goal in
 * no other circle is then an ordinary private one). Their messages stay, under their names. The creator's right to rename
 * passes to the longest-standing member left; a circle with nobody left is deleted with
 * its talk (photos too) and invites; otherwise links to its photos are revoked. Used by leaveCircle and by account deletion.
 */
export const removeFromCircle = async (
  db: Firestore,
  circleId: string,
  userDocIds: ReadonlySet<string>,
): Promise<void> => {
  const circleRef = circles(db).doc(circleId);
  const empty = await db.runTransaction(async (tx) => {
    const circle = circleData(await tx.get(circleRef));
    if (!circle) return false;
    const leaving = circle.members.filter((id) => userDocIds.has(id));
    if (!leaving.length) return false;
    const memberSnaps = await Promise.all(
      leaving.map((id) => tx.get(membersOf(circleRef).doc(id))),
    );
    const kept = circle.members
      .map((id, i) => ({ id, uid: circle.memberUids[i] }))
      .filter((m) => !userDocIds.has(m.id));
    const goalRefs = memberSnaps.flatMap((m) => {
      const goalId = m.get("goalId");
      return typeof goalId === "string" && goalId ? [goalsOf(db, m.id).doc(goalId)] : [];
    });
    const goalSnaps = await Promise.all(goalRefs.map((ref) => tx.get(ref)));
    for (const goal of goalSnaps) {
      // The goal may be gone already: its owner can't delete it while it's in a circle,
      // but account deletion and log purges can.
      if (!goal.exists) continue;
      const left = goalCircleIds(goal.data()!).filter((id) => id !== circleId);
      tx.update(goal.ref, {
        circleIds: left,
        circleId: FieldValue.delete(),
        // Still followed for its other circles while open; a closed goal's is gone already.
        ...(left.length && !goal.get("result") ? {} : { circleLedgerId: FieldValue.delete() }),
      });
    }
    for (const member of memberSnaps) tx.delete(member.ref);
    if (!kept.length) return true;
    tx.update(circleRef, {
      members: kept.map((m) => m.id),
      memberUids: kept.map((m) => m.uid),
      ...(userDocIds.has(circle.createdBy) ? { createdBy: kept[0].id } : {}),
    });
    return false;
  });
  if (empty) {
    // Invites go with it, and the notes about them in their invitees' inboxes.
    await deleteCircleInvites(db, circleRef);
    await deleteTreeRootLast(db, circleRef);
    await deleteCirclePhotos(circleId);
  } else {
    // Whoever left keeps no way into the talk's photos, even a link they saved. Leaving
    // has happened either way, so a failure here is reported, not thrown.
    await revokeCirclePhotoLinks(circleId).catch((error) =>
      reportError(error, { action: "revoke_circle_photo_links", extra: { circleId } }),
    );
  }
};

/** Leave a circle. Your goal carries on as your own. */
export const leaveCircle = onCall(
  withSentryCall("leaveCircle", async (request) => {
    const req = parseCircleRef(request.data);
    if (!req) throw new HttpsError("invalid-argument", "Expected { circleId }.");
    const db = getFirestore();
    const { me } = await signedInCaller(request.auth);
    await removeFromCircle(db, req.circleId, new Set([me.id]));
    return { ok: true };
  }),
);

/** Rename a circle: its creator only. Pending invites show the new name too. */
export const renameCircle = onCall(
  withSentryCall("renameCircle", async (request) => {
    const req = parseRenameCircle(request.data);
    if (!req)
      throw new HttpsError("invalid-argument", "Give the circle a name, up to 40 characters.");
    const db = getFirestore();
    const { me } = await signedInCaller(request.auth);
    const circleRef = circles(db).doc(req.circleId);
    const circle = circleData(await circleRef.get());
    if (!circle || circle.createdBy !== me.id) {
      throw new HttpsError("permission-denied", "Only whoever started the circle can rename it.");
    }
    const invites = await invitesOf(circleRef).get();
    const batch = db.batch();
    batch.update(circleRef, { title: req.title });
    for (const invite of invites.docs) batch.update(invite.ref, { title: req.title });
    await batch.commit();
    return { ok: true };
  }),
);
