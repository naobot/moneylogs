// functions/scripts/backfill-note-suggestions.ts (run from functions/)
//
// Build every member's note suggestions (ledgers/{id}/noteSuggestions/{uid}, behind the
// financial log's note autocomplete) from all of their entries in each log. New entries
// are recounted by the updateNoteSuggestions Cloud Function; this covers everything from
// before it was deployed. Overwrites, so it's safe to re-run.
//
// Each member's doc is read and written in one transaction that re-reads the log, with the
// trigger's guard (keepsSuggestions): a log deleted, or a member gone (account deletion),
// since the log list was read is skipped, so the backfill can't put erased notes back.
//
// Uses the Admin SDK with Application Default Credentials:
//   gcloud auth application-default login
//   npx tsx scripts/backfill-note-suggestions.ts            # dry run, prints counts
//   npx tsx scripts/backfill-note-suggestions.ts --write    # writes
//
// Against the emulator instead: FIRESTORE_EMULATOR_HOST=127.0.0.1:8888 npx tsx ...
import { initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { buildSuggestions, keepsSuggestions } from "../src/noteSuggestionsPlan";

declare const process: { argv: string[]; exit(code?: number): never };

const write = process.argv.includes("--write");

initializeApp({ projectId: "moneylogs-89ebf" });
const db = getFirestore();

const main = async () => {
  const ledgers = await db.collection("ledgers").select().get();
  let docs = 0;
  let notes = 0;
  let skipped = 0;
  for (const { ref: ledgerRef } of ledgers.docs) {
    const members = ((await ledgerRef.get()).get("memberUids") ?? []) as string[];
    for (const uid of members) {
      const ref = ledgerRef.collection("noteSuggestions").doc(uid);
      const counted = await db.runTransaction(async (tx) => {
        // Read again here: the write below only lands if this is still true when it does.
        const ledger = await tx.get(ledgerRef);
        if (!keepsSuggestions(ledger.data(), uid)) return null;
        const entries = await tx.get(ledgerRef.collection("entries").where("authorUid", "==", uid));
        const built = buildSuggestions(
          entries.docs.map((e) => e.data()),
          uid,
        );
        if (write) tx.set(ref, { notes: built, updatedAt: FieldValue.serverTimestamp() });
        return Object.keys(built).length;
      });
      if (counted === null) {
        skipped++;
        continue;
      }
      docs++;
      notes += counted;
    }
  }
  console.log(
    `${ledgers.size} logs, ${docs} suggestion docs, ${notes} notes, ${skipped} skipped (log or member gone)${
      write ? ": ✅ written" : " (dry run, pass --write to write)"
    }`,
  );
};

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
