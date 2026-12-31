// functions/scripts/rebuild-split-months.ts (run from functions/)
//
// Split costs switched from "follow the cash" to "your share, whoever paid" (Dec 2026):
// each member's spending is their share of a split expense, in its category, whoever
// paid; payments (paybacks, loans) are never spending; a share of someone without an
// account is nobody's. Months summarised before that counted the cash, so every month
// holding a split, a payment or a cost someone else paid is rebuilt here with the new
// rule, and any sublog roll-up it feeds (monthRepair.ts).
//
// Run it once, after the functions deploy that brings the new rule (until then the
// trigger would write the old one back). Months written since are already right.
//
// Dry run by default. Uses the Admin SDK with Application Default Credentials:
//   gcloud auth application-default login
//   vpx scripts/rebuild-split-months.ts                   # dry run: lists what differs
//   vpx scripts/rebuild-split-months.ts --write           # rewrites own months + live roll-ups
//   vpx scripts/rebuild-split-months.ts --write --frozen  # ...and frozen roll-ups
//
// Against the emulator instead: FIRESTORE_EMULATOR_HOST=127.0.0.1:8888 vpx ...
import { initializeApp } from "firebase-admin/app";
import { DocumentSnapshot, getFirestore, Query } from "firebase-admin/firestore";
import { repairMonths } from "./monthRepair";

declare const process: { argv: string[]; exit(code?: number): never };

initializeApp({ projectId: "moneylogs-89ebf" });
const db = getFirestore();

/** Only logs that have set up splitting or added a person can hold any of these. */
const mayHaveSplits = (ledger: DocumentSnapshot) =>
  !!ledger.get("split") || ((ledger.get("people") as unknown[] | undefined) ?? []).length > 0;

const monthsIn = async (query: Query) =>
  (await query.select("month").get()).docs.map((d) => d.get("month") as string);

repairMonths({
  db,
  write: process.argv.includes("--write"),
  frozenToo: process.argv.includes("--frozen"),
  found: "with splits, payments or costs someone else paid",
  monthsOf: async (ledger) => {
    if (!mayHaveSplits(ledger)) return [];
    const entries = ledger.ref.collection("entries");
    const found = await Promise.all([
      monthsIn(entries.where("kind", "==", "payment")),
      monthsIn(entries.where("split", "!=", null)),
      monthsIn(entries.where("paidBy", "!=", null)),
    ]);
    return [...new Set(found.flat())].sort();
  },
}).then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
