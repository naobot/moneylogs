import { HttpsError } from "firebase-functions/v2/https";
import type { DocumentReference, DocumentSnapshot, Firestore } from "firebase-admin/firestore";

/**
 * Where block docs are read from: the database, or a transaction. Read inside the
 * transaction that acts on the answer (a join, a friendship), a block committed meanwhile
 * either shows up or makes the transaction retry, so it can't slip through between the
 * check and the write.
 */
type Reader = { getAll: (...refs: DocumentReference[]) => Promise<DocumentSnapshot[]> };

/**
 * Block checks for every way of reaching someone (see moderation.ts). Kept apart from
 * moderation.ts so friends.ts and the invite callables can use them without a cycle.
 * users/{userDocId}/blocks/{blockedUserDocId} records who someone has blocked.
 */

export const blocksRef = (db: Firestore, userDocId: string) =>
  db.collection("users").doc(userDocId).collection("blocks");

/** Whether either person has blocked the other. */
export const isBlockedEitherWay = async (
  db: Firestore,
  a: string,
  b: string,
  reader: Reader = db,
): Promise<boolean> => {
  const [ab, ba] = await reader.getAll(blocksRef(db, a).doc(b), blocksRef(db, b).doc(a));
  return ab.exists || ba.exists;
};

/**
 * Throws if either person has blocked the other. The message is deliberately vague, so
 * the person reaching out can't tell they've been blocked.
 */
export const assertNotBlocked = async (
  db: Firestore,
  a: string,
  b: string,
  reader: Reader = db,
): Promise<void> => {
  if (await isBlockedEitherWay(db, a, b, reader)) {
    throw new HttpsError("permission-denied", "Couldn't send that.", { reason: "unavailable" });
  }
};

/** Everyone in `candidates` who has blocked `actorId` (for notification fan-out). */
export const blockersAmong = async (
  db: Firestore,
  actorId: string,
  candidates: readonly string[],
  reader: Reader = db,
): Promise<Set<string>> => {
  if (!candidates.length) return new Set();
  const snaps = await reader.getAll(...candidates.map((id) => blocksRef(db, id).doc(actorId)));
  return new Set(candidates.filter((_, i) => snaps[i].exists));
};

/** Of `candidates`, the ones either blocking or blocked by `userDocId`. */
export const blockedEitherWayAmong = async (
  db: Firestore,
  userDocId: string,
  candidates: readonly string[],
): Promise<Set<string>> => {
  if (!candidates.length) return new Set();
  const [mine, theirs] = await Promise.all([
    blocksRef(db, userDocId).get(),
    blockersAmong(db, userDocId, candidates),
  ]);
  const out = new Set(theirs);
  for (const d of mine.docs) if (candidates.includes(d.id)) out.add(d.id);
  return out;
};

/**
 * Whether anyone in a log has blocked `joinerDocId`. Blocking promises that the blocked
 * person can't join your logs, whether you created the log or joined it; both joinLog and
 * joinLedger refuse them as if the link were dead.
 */
export const blockedByAMember = async (
  db: Firestore,
  joinerDocId: string,
  memberDocIds: readonly string[],
  reader: Reader = db,
): Promise<boolean> =>
  (
    await blockersAmong(
      db,
      joinerDocId,
      memberDocIds.filter((id) => id !== joinerDocId),
      reader,
    )
  ).size > 0;
