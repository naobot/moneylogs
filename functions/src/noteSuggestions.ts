import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { FieldValue, Firestore, getFirestore } from "firebase-admin/firestore";
import {
  applyRecount,
  keepsSuggestions,
  notesToRecount,
  NoteSuggestions,
  SuggestibleEntry,
} from "./noteSuggestionsPlan";
import { withSentry } from "./sentry";

/**
 * Bring `uid`'s note suggestions in a log up to date after one of their entries changed
 * (`before`/`after` as the event carries them), in one transaction:
 *
 * - Each note the entry used, before or after, is recounted from the entries there now
 *   (by author and the note's known spellings), and takes its wording and category from
 *   the latest of them. Nothing is added or subtracted per event, so events arriving out
 *   of order (a delete before its create) or twice still leave the right result, and
 *   deleting a note's latest entry hands its details to the one before.
 * - Only members keep a doc. The ledger is read in the same transaction, and
 *   deleteAccount drops the doc in the transaction that removes the member, so the two
 *   serialise: a late event for someone who has left writes nothing, and clears any doc.
 *
 * Exported so it can be run on its own (against the emulator, say).
 */
export const reconcileNoteSuggestions = async (
  db: Firestore,
  ledgerId: string,
  uid: string,
  before: SuggestibleEntry | undefined,
  after: SuggestibleEntry | undefined,
): Promise<void> => {
  const ledgerRef = db.collection("ledgers").doc(ledgerId);
  const ref = ledgerRef.collection("noteSuggestions").doc(uid);
  await db.runTransaction(async (tx) => {
    const ledger = await tx.get(ledgerRef);
    const snap = await tx.get(ref);
    if (!keepsSuggestions(ledger.data(), uid)) {
      // A log being deleted is cleared by deleteLog; a non-member's leftovers go here.
      if (ledger.exists && ledger.get("deleting") !== true && snap.exists) tx.delete(ref);
      return;
    }
    let notes = (snap.get("notes") ?? {}) as NoteSuggestions;
    const recounts = notesToRecount(notes, before, after, uid);
    if (!recounts.length) return;
    for (const { key, variants } of recounts) {
      const uses = ledgerRef
        .collection("entries")
        .where("authorUid", "==", uid)
        .where("note", "in", variants);
      const count = (await tx.get(uses.count())).data().count;
      const latest = count
        ? (
            await tx.get(uses.orderBy("date", "desc").orderBy("createdAt", "desc").limit(1))
          ).docs[0]?.data()
        : undefined;
      notes = applyRecount(notes, key, variants, {
        count,
        latest: (latest as SuggestibleEntry | undefined) ?? null,
      });
    }
    tx.set(ref, { notes, updatedAt: FieldValue.serverTimestamp() });
  });
};

/**
 * Keep each author's note suggestions (ledgers/{ledgerId}/noteSuggestions/{uid}, see
 * noteSuggestionsPlan.ts) in step with their entries, for the note autocomplete.
 */
export const updateNoteSuggestions = onDocumentWritten(
  "ledgers/{ledgerId}/entries/{entryId}",
  withSentry("updateNoteSuggestions", async (event) => {
    const before = event.data?.before?.data() as SuggestibleEntry | undefined;
    const after = event.data?.after?.data() as SuggestibleEntry | undefined;
    // An entry only ever has one author (rules), but cover both sides anyway.
    const uids = new Set(
      [before?.authorUid, after?.authorUid].filter((u): u is string => typeof u === "string"),
    );
    const db = getFirestore();
    for (const uid of uids) {
      await reconcileNoteSuggestions(db, event.params.ledgerId, uid, before, after);
    }
  }),
);
