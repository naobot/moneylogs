// functions/scripts/backfill-sublog-fixed.ts (run from functions/)
//
// Sublog roll-ups (ledgers/{parent}/rollups/{YYYY-MM}__{linkId}) gained a fixed part in
// Dec 2026: what the sublog spent in its own fixed categories (sublogFixedByCategory,
// fixedByDay, fixedByMember), so the parent's budget, buddy, graphs, Home and luck set it
// aside like the parent's own fixed costs. New and edited months get it from the
// triggers; until a month is rebuilt, its sublog's fixed costs count as everyday spending
// in the parent, as before.
//
// This rebuilds every live link's months (rebuildLink: the member-change trigger's own
// code), which rewrites the roll-ups and then the parents' month summaries. Frozen
// months (ended links) are never rebuilt and stay as they were. No budget alerts are
// sent: this only re-reads what was already spent; any now due go out with the next entry.
//
// Dry run by default. Uses the Admin SDK with Application Default Credentials:
//   gcloud auth application-default login
//   vpx scripts/backfill-sublog-fixed.ts            # dry run: lists the live links
//   vpx scripts/backfill-sublog-fixed.ts --write    # rebuilds them
//
// Against the emulator instead: FIRESTORE_EMULATOR_HOST=127.0.0.1:8888 vpx ...
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { rebuildLink } from "../src/sublogs";

declare const process: { argv: string[]; exit(code?: number): never };

const write = process.argv.includes("--write");

initializeApp({ projectId: "moneylogs-89ebf" });
const db = getFirestore();

const main = async () => {
  const links = await db.collection("sublogLinks").get();
  const live = links.docs.filter((d) => !d.get("endedAt"));
  console.log(`${write ? "Rebuilding" : "Dry run:"} ${live.length} live of ${links.size} links`);
  let rebuilt = 0;
  for (const link of live) {
    console.log(`  ${link.id} since ${String(link.get("since"))}`);
    if (!write) continue;
    await rebuildLink(db, link.id, [], "skip");
    rebuilt++;
  }
  console.log(write ? `${rebuilt} links rebuilt.` : "Pass --write to rebuild them.");
};

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
