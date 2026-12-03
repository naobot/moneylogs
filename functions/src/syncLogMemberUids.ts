import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { Firestore, getFirestore } from "firebase-admin/firestore";
import { memberDocIds, memberUidsUpdate } from "./logMemberUidsPlan";
import { withSentry } from "./sentry";

/** The auth uid behind each users/ doc id (null where the doc is gone). */
export const uidsOfUserDocs = async (
  db: Firestore,
  docIds: string[],
): Promise<(string | null)[]> => {
  if (!docIds.length) return [];
  const snaps = await db.getAll(...docIds.map((id) => db.collection("users").doc(id)));
  return snaps.map((s) => {
    const uid = s.exists ? s.get("userId") : null;
    return typeof uid === "string" && uid ? uid : null;
  });
};

/**
 * Keep log_groups.memberUids in step with `members` (see logMemberUidsPlan). Most
 * writes to a log (title, analytics) leave `members` alone and stop before any read.
 */
export const syncLogMemberUids = onDocumentWritten(
  "log_groups/{groupId}",
  withSentry("syncLogMemberUids", async (event) => {
    const after = event.data?.after;
    if (!after?.exists) return;
    const data = after.data() ?? {};
    const ids = memberDocIds(data.members);
    const before = memberDocIds(event.data?.before.data()?.members);
    const membersChanged = ids.length !== before.length || ids.some((id, i) => id !== before[i]);
    if (!membersChanged && Array.isArray(data.memberUids)) return;

    const db = getFirestore();
    const next = memberUidsUpdate(data.memberUids, await uidsOfUserDocs(db, ids));
    if (next) await after.ref.update({ memberUids: next });
  }),
);
