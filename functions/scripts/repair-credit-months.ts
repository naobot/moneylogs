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
import {
  DocumentReference,
  DocumentSnapshot,
  FieldValue,
  getFirestore,
} from "firebase-admin/firestore";
import { recomputeMonth } from "../src/ledgerMonths";
import { freshMonth, summaryDrift } from "../src/ledgerRepair";
import { RollupDoc, rollupDocId, rollupFor } from "../src/ledgerRollup";

declare const process: { argv: string[]; exit(code?: number): never };

const write = process.argv.includes("--write");
const frozenToo = process.argv.includes("--frozen");

initializeApp({ projectId: "moneylogs-89ebf" });
const db = getFirestore();

let checked = 0;
let differing = 0;
let fixed = 0;
let frozenReported = 0;

const monthEntries = async (ledgerRef: DocumentReference, month: string) =>
  (await ledgerRef.collection("entries").where("month", "==", month).get()).docs.map((d) =>
    d.data(),
  );

/** A ledger's own month: stored summary vs its entries (and roll-ups into it). */
const repairMonth = async (ledger: DocumentSnapshot, month: string, why: string) => {
  checked++;
  const ref = ledger.ref;
  const [stored, entries, rollups] = await Promise.all([
    ref.collection("months").doc(month).get(),
    monthEntries(ref, month),
    ledger.get("hasRollups") === true
      ? ref.collection("rollups").where("month", "==", month).get()
      : null,
  ]);
  const fresh = freshMonth(
    entries,
    (rollups?.docs ?? []).map((d) => d.data() as Partial<RollupDoc>),
  );
  const drift = summaryDrift(stored.exists ? stored.data() : undefined, fresh);
  if (!drift.length) return;
  differing++;
  console.log(`  ${ref.id} ${month} (${why}): ${drift.join(", ")} differ`);
  if (write) {
    await recomputeMonth(db, ref, month);
    fixed++;
  }
};

/** The child's roll-up into its parent for one month; true when it was rewritten. */
const repairRollup = async (
  link: DocumentSnapshot,
  parent: DocumentSnapshot,
  childRef: DocumentReference,
  month: string,
): Promise<boolean> => {
  checked++;
  const linkId = (link.get("linkId") as string | undefined) ?? link.id;
  const categoryId = link.get("categoryId") as string;
  const rollupRef = parent.ref.collection("rollups").doc(rollupDocId(month, linkId));
  const existing = await rollupRef.get();
  const frozen = existing.get("frozen") === true;
  // An ended link keeps only frozen months; anything else was dropped on purpose.
  if (link.get("endedAt") && !frozen) return false;
  // Frozen: the members it counted then (their uids key byMember), not the parent's now.
  const members = frozen
    ? Object.keys((existing.get("byMember") as object | undefined) ?? {})
    : ((parent.get("memberUids") as string[] | undefined) ?? []);
  const fresh = rollupFor(await monthEntries(childRef, month), members, categoryId);
  const drift = summaryDrift(existing.exists ? existing.data() : undefined, fresh);
  if (!drift.length) return false;
  differing++;
  const label = `  ${parent.id} ← ${childRef.id} ${month} roll-up${frozen ? " (frozen)" : ""}`;
  console.log(`${label}: ${drift.join(", ")} differ`);
  if (frozen && !frozenToo) {
    frozenReported++;
    return false;
  }
  if (!write) return false;
  if (fresh.entryCount === 0 && !frozen) {
    await rollupRef.delete();
  } else {
    await rollupRef.set({
      month,
      linkId,
      categoryId,
      ...fresh,
      ...(frozen ? { frozen: true } : {}),
      computedAt: FieldValue.serverTimestamp(),
    });
  }
  fixed++;
  return true;
};

const main = async () => {
  const ledgers = await db.collection("ledgers").get();
  let withCredits = 0;
  for (const ledger of ledgers.docs) {
    if (ledger.get("deleting") === true) continue;
    const credits = await ledger.ref
      .collection("entries")
      .where("kind", "==", "credit")
      .select("month")
      .get();
    const months = [...new Set(credits.docs.map((d) => d.get("month") as string))].sort();
    if (!months.length) continue;
    withCredits++;

    for (const month of months) await repairMonth(ledger, month, "own");

    // This ledger as a sublog: its months roll up into a parent.
    const links = await db.collection("sublogLinks").where("childId", "==", ledger.id).get();
    for (const link of links.docs) {
      const parent = await db
        .collection("ledgers")
        .doc(link.get("parentId") as string)
        .get();
      if (!parent.exists || parent.get("deleting") === true) continue;
      const since = link.get("since") as string;
      for (const month of months.filter((m) => m >= since)) {
        // Rebuild the parent's month when its roll-up changed, and check it either way.
        await repairRollup(link, parent, ledger.ref, month);
        await repairMonth(parent, month, "parent");
      }
    }
  }
  console.log(
    `${ledgers.size} logs, ${withCredits} with money in; ${checked} summaries checked, ` +
      `${differing} differ` +
      (write ? `, ${fixed} rewritten` : " (dry run, pass --write to rewrite)") +
      (frozenReported ? `; ${frozenReported} frozen left as they are (--frozen)` : ""),
  );
};

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
