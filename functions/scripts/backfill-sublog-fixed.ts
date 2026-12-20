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
// It reports what's stale first (isStaleRollup: live roll-ups without the fixed split),
// and parents whose linked line is still marked fixed: that flag no longer counts once
// functions are deployed, so their sublog's fixed costs count as everyday spending until
// rebuilt (run this straight after the deploy). With --write it checks again afterwards
// and exits 1 if anything is still stale.
//
// Dry run by default. Uses the Admin SDK with Application Default Credentials:
//   gcloud auth application-default login
//   vpx scripts/backfill-sublog-fixed.ts            # dry run: lists the live links
//   vpx scripts/backfill-sublog-fixed.ts --write    # rebuilds them
//
// Against the emulator instead: FIRESTORE_EMULATOR_HOST=127.0.0.1:8888 vpx ...
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { isStaleRollup } from "../src/ledgerRollup";
import { rebuildLink } from "../src/sublogs";

declare const process: { argv: string[]; exit(code?: number): never };

const write = process.argv.includes("--write");

initializeApp({ projectId: "moneylogs-89ebf" });
const db = getFirestore();

type Link = { childId: string; parentId: string; categoryId: string; since: string };

/** Each live link's stale roll-up months, and whether its parent line is marked fixed. */
const survey = async (links: ReadonlyArray<{ id: string; data: Link }>) =>
  Promise.all(
    links.map(async ({ id, data }) => {
      const parent = db.collection("ledgers").doc(data.parentId);
      const [rollups, ledger] = await Promise.all([
        parent.collection("rollups").where("linkId", "==", id).get(),
        parent.get(),
      ]);
      const categories = (ledger.get("categories") ?? []) as Array<{
        id?: string;
        fixed?: unknown;
      }>;
      return {
        id,
        since: data.since,
        stale: rollups.docs
          .filter((d) => isStaleRollup(d.data()))
          .map((d) => d.get("month") as string),
        frozenOld: rollups.docs.filter(
          (d) => d.get("frozen") === true && d.get("fixedSplit") !== true,
        ).length,
        lineMarkedFixed: categories.some((c) => c.id === data.categoryId && c.fixed === true),
      };
    }),
  );

const main = async () => {
  const all = await db.collection("sublogLinks").get();
  const live = all.docs
    .filter((d) => !d.get("endedAt"))
    .map((d) => ({ id: d.id, data: d.data() as Link }));
  console.log(`${write ? "Rebuilding" : "Dry run:"} ${live.length} live of ${all.size} links`);
  const before = await survey(live);
  for (const s of before) {
    const notes = [
      `${s.stale.length} stale month${s.stale.length === 1 ? "" : "s"}${s.stale.length ? ` (${s.stale.sort().join(", ")})` : ""}`,
      ...(s.frozenOld ? [`${s.frozenOld} frozen, kept as they were`] : []),
      ...(s.lineMarkedFixed ? ["parent line marked fixed: no longer counts"] : []),
    ];
    console.log(`  ${s.id} since ${s.since}: ${notes.join("; ")}`);
  }
  const staleCount = before.reduce((n, s) => n + s.stale.length, 0);
  console.log(`${staleCount} stale roll-ups.`);
  if (!write) {
    console.log("Pass --write to rebuild them.");
    return;
  }
  for (const { id } of live) await rebuildLink(db, id, [], "skip");
  const after = await survey(live);
  const left = after.filter((s) => s.stale.length);
  for (const s of left) console.log(`  still stale: ${s.id} (${s.stale.join(", ")})`);
  console.log(
    left.length ? "Some roll-ups are still stale: see Sentry (sublog_rollup)." : "None stale.",
  );
  if (left.length) process.exit(1);
};

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
