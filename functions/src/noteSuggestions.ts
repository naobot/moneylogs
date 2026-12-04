import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { applyEntryChange, NoteSuggestions, SuggestibleEntry } from "./noteSuggestionsPlan";
import { withSentry } from "./sentry";

/**
 * Keep each author's note suggestions (ledgers/{ledgerId}/noteSuggestions/{uid}, see
 * noteSuggestionsPlan.ts) in step with their entries, for the note autocomplete.
 *
 * Adjusted per write rather than recomputed, which would read the whole log each time.
 * Triggers are at-least-once, so a retried event can count a note twice: counts only rank
 * suggestions, and scripts/backfill-note-suggestions.ts rebuilds them exactly. Imports
 * count like any entry; scheduled payments don't (the plan skips them).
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
    if (!uids.size) return;

    const db = getFirestore();
    const ledgerRef = db.collection("ledgers").doc(event.params.ledgerId);
    for (const uid of uids) {
      const ref = ledgerRef.collection("noteSuggestions").doc(uid);
      await db.runTransaction(async (tx) => {
        // A log being deleted (deleteLog) mustn't get new docs under it.
        const ledger = await tx.get(ledgerRef);
        if (!ledger.exists || ledger.get("deleting") === true) return;
        const snap = await tx.get(ref);
        const notes = (snap.get("notes") ?? {}) as NoteSuggestions;
        const next = applyEntryChange(notes, before, after, uid);
        if (!next) return;
        tx.set(ref, { notes: next, updatedAt: FieldValue.serverTimestamp() });
      });
    }
  }),
);
