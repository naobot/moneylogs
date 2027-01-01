// functions/scripts/repair-credit-months.ts (run from functions/)
//
// Recovery for money in (kind "credit", PR #342). Month summaries (ledgers/{id}/months/)
// and sublog roll-ups (ledgers/{parent}/rollups/) are stored, not computed on read. If code
// from before credits ever runs while credit entries exist (rules deployed before
// functions, or functions rolled back), it counts every refund and income as spending and
// saves that, and reverting rules doesn't undo it. This finds every month with a credit
// in it, compares what's stored with what the entries say now, and rewrites what differs.
//
// - Own months are rewritten with recomputeMonth, the same code the trigger runs. Budget
//   alerts are not re-sent.
// - A live sublog link's roll-up into its parent is rebuilt, then the parent's month.
// - A frozen roll-up (the link has ended) is only reported: rebuilding it would also take
//   in edits made to the sublog after the unlink. Pass --frozen to rebuild those too,
//   counting the members it already counted.
//
// Dry run by default. Uses the Admin SDK with Application Default Credentials:
//   gcloud auth application-default login
//   vpx scripts/repair-credit-months.ts                   # dry run: lists what differs
//   vpx scripts/repair-credit-months.ts --write           # rewrites own months + live roll-ups
//   vpx scripts/repair-credit-months.ts --write --frozen  # ...and frozen roll-ups
//
// Against the emulator instead: FIRESTORE_EMULATOR_HOST=127.0.0.1:8888 vpx ...
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { repairMonths } from "./monthRepair";

declare const process: { argv: string[]; exit(code?: number): never };

initializeApp({ projectId: "moneylogs-89ebf" });
const db = getFirestore();

repairMonths({
  db,
  write: process.argv.includes("--write"),
  frozenToo: process.argv.includes("--frozen"),
  found: "with money in",
  monthsOf: async (ledger) => {
    const credits = await ledger.ref
      .collection("entries")
      .where("kind", "==", "credit")
      .select("month")
      .get();
    return [...new Set(credits.docs.map((d) => d.get("month") as string))].sort();
  },
}).then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
