// functions/scripts/backfill-note-suggestions.ts (run from functions/)
//
// Build every member's note suggestions (ledgers/{id}/noteSuggestions/{uid}, behind the
// financial log's note autocomplete) from all of each log's entries. New entries are counted
// by the updateNoteSuggestions Cloud Function; this covers everything from before it was
// deployed, and rebuilds counts exactly if they ever drift. Overwrites, so it's safe to re-run.
//
// Uses the Admin SDK with Application Default Credentials:
//   gcloud auth application-default login
//   npx tsx scripts/backfill-note-suggestions.ts            # dry run, prints counts
//   npx tsx scripts/backfill-note-suggestions.ts --write    # writes
//
// Against the emulator instead: FIRESTORE_EMULATOR_HOST=127.0.0.1:8888 npx tsx ...
import { initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { buildSuggestions, SuggestibleEntry } from "../src/noteSuggestionsPlan";

declare const process: { argv: string[]; exit(code?: number): never };

const write = process.argv.includes("--write");

initializeApp({ projectId: "moneylogs-89ebf" });
const db = getFirestore();

const main = async () => {
  const ledgers = await db.collection("ledgers").get();
  let docs = 0;
  let notes = 0;
  for (const ledger of ledgers.docs) {
    if (ledger.get("deleting") === true) continue;
    const entries = await ledger.ref.collection("entries").get();
    const built = buildSuggestions(entries.docs.map((e) => e.data() as SuggestibleEntry));
    // Only current members get a doc: a deleted account's notes stay gone.
    const members = new Set((ledger.get("memberUids") ?? []) as string[]);
    for (const [uid, suggestions] of built) {
      if (!members.has(uid)) continue;
      docs++;
      notes += Object.keys(suggestions).length;
      if (write) {
        await ledger.ref
          .collection("noteSuggestions")
          .doc(uid)
          .set({ notes: suggestions, updatedAt: FieldValue.serverTimestamp() });
      }
    }
  }
  console.log(
    `${ledgers.size} logs, ${docs} suggestion docs, ${notes} notes${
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
