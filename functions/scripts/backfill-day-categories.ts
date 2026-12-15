// functions/scripts/backfill-day-categories.ts (run from functions/)
//
// Month summaries (ledgers/{id}/months/{YYYY-MM}) gained byDayCategory in Dec 2026: each
// day's spending split by category, so the buddy can leave fixed costs (rent, bills) out
// of its heavy/light days and its "this month against last" (withoutFixedCosts). New and
// edited months get it from the trigger. Until a log's current and previous months both
// have it, the buddy keeps fixed costs in for both (everydayMonths), as before.
//
// This rewrites months that have spending days but no byDayCategory, with recomputeMonth
// (the trigger's own code; budget alerts are not re-sent). By default only the current
// and previous month, which is all the buddy reads; --months N goes N months back.
//
// Dry run by default. Uses the Admin SDK with Application Default Credentials:
//   gcloud auth application-default login
//   vpx scripts/backfill-day-categories.ts                # dry run: counts what it would rewrite
//   vpx scripts/backfill-day-categories.ts --write        # rewrites them
//   vpx scripts/backfill-day-categories.ts --months 6     # look further back
//
// Against the emulator instead: FIRESTORE_EMULATOR_HOST=127.0.0.1:8888 vpx ...
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { hasDayCategories } from "../src/ledgerAggregate";
import { recomputeMonth } from "../src/ledgerMonths";

declare const process: { argv: string[]; exit(code?: number): never };

const write = process.argv.includes("--write");
const monthsArg = process.argv.indexOf("--months");
const monthsBack = monthsArg >= 0 ? Number(process.argv[monthsArg + 1]) : 2;
if (!Number.isInteger(monthsBack) || monthsBack < 1) {
  console.error("--months takes a whole number of months, 1 or more");
  process.exit(1);
}

initializeApp({ projectId: "moneylogs-89ebf" });
const db = getFirestore();

// The latest month that is "now" somewhere (UTC+14), then the ones before it.
const now = new Date(Date.now() + 14 * 3600_000);
const months = Array.from({ length: monthsBack }, (_, n) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - n, 1)).toISOString().slice(0, 7),
);

const main = async () => {
  console.log(`${write ? "Rewriting" : "Dry run:"} months ${months.join(", ")}`);
  const ledgers = await db.collection("ledgers").get();
  let checked = 0;
  let missing = 0;
  let rewritten = 0;
  for (const ledger of ledgers.docs) {
    if (ledger.get("deleting") === true) continue;
    const snaps = await db.getAll(...months.map((m) => ledger.ref.collection("months").doc(m)));
    for (const [i, snap] of snaps.entries()) {
      if (!snap.exists) continue;
      checked++;
      if (hasDayCategories(snap.data())) continue;
      missing++;
      console.log(`  ${ledger.id} ${months[i]}`);
      if (write) {
        await recomputeMonth(db, ledger.ref, months[i]);
        rewritten++;
      }
    }
  }
  console.log(
    `${checked} month summaries checked, ${missing} without the day split` +
      (write ? `, ${rewritten} rewritten.` : ". Pass --write to rewrite them."),
  );
};

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
