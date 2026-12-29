// functions/scripts/backfill-goal-circle-ids.ts (run from functions/)
//
// Puts every open goal's circle links in the current shape and drops links to circles it
// isn't in any more. Run after the rules + functions deploy, and again after any rollback.
//
// - Goals made in a circle before goals and circles were separated carry one `circleId`;
//   now a goal lists its circles in `circleIds` (functions/src/circlePlan.ts). This moves
//   `circleId` into `circleIds` and deletes it.
// - A link is live while that circle's member doc for the goal's owner names this goal.
//   One without (a leave handled by a functions revision that only knew `circleId`, as can
//   happen mid-deploy) would keep the goal's days locked and its delete blocked with no
//   circle left to leave, so it's dropped.
// - `circleLedgerId` is set while an open goal has a live link, and removed when none is
//   left, as the circle callables do.
//
// Closed goals keep their links as history and are only moved to the new shape. It reads
// every goal (no index needed; goals are few), so it also finds goals whose old leave
// cleared `circleLedgerId` but left `circleIds`. Safe to re-run: a goal already right is
// skipped, and each write only goes through if the goal hasn't changed since it was read.
//
// Uses the Admin SDK with Application Default Credentials:
//   gcloud auth application-default login
//   npx tsx scripts/backfill-goal-circle-ids.ts            # dry run, prints what it would do
//   npx tsx scripts/backfill-goal-circle-ids.ts --write    # writes
//
// Against the emulator instead: FIRESTORE_EMULATOR_HOST=127.0.0.1:8888 npx tsx ...
import { initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { goalCircleIds } from "../src/circlePlan";

declare const process: { argv: string[]; exit(code?: number): never };

const write = process.argv.slice(2).includes("--write");

initializeApp({ projectId: "moneylogs-89ebf" });
const db = getFirestore();

const sameIds = (a: string[], b: unknown) =>
  Array.isArray(b) && a.length === b.length && a.every((id, i) => b[i] === id);

const main = async () => {
  const goals = await db.collectionGroup("goals").get();
  let linked = 0;
  let fixed = 0;
  let skipped = 0;
  for (const goal of goals.docs) {
    const owner = goal.ref.parent.parent;
    if (!owner || owner.parent.id !== "users") continue;
    const data = goal.data();
    const listed = goalCircleIds(data);
    const legacy = "circleId" in data;
    if (!listed.length && !legacy) continue;
    linked++;
    const open = !data.result;

    let ids = listed;
    if (open) {
      const members = await Promise.all(
        listed.map((id) =>
          db.collection("circles").doc(id).collection("members").doc(owner.id).get(),
        ),
      );
      ids = listed.filter((_, i) => members[i].exists && members[i].get("goalId") === goal.id);
    }
    const ledgerId = open && ids.length ? data.ledgerId : undefined;
    const update: Record<string, unknown> = {};
    if (legacy) update.circleId = FieldValue.delete();
    if (legacy || !sameIds(ids, data.circleIds)) update.circleIds = ids;
    if (open && ledgerId !== data.circleLedgerId)
      update.circleLedgerId = ledgerId === undefined ? FieldValue.delete() : ledgerId;
    if (!Object.keys(update).length) continue;

    const dropped = listed.filter((id) => !ids.includes(id));
    console.log(
      `${goal.ref.path}: circleIds [${ids.join(", ")}]` +
        (legacy ? ` (from circleId ${data.circleId})` : "") +
        (dropped.length ? `, dropped [${dropped.join(", ")}] (not a member)` : "") +
        ("circleLedgerId" in update ? `, circleLedgerId ${ledgerId ?? "removed"}` : ""),
    );
    if (!write) {
      fixed++;
      continue;
    }
    try {
      await goal.ref.update(update, { lastUpdateTime: goal.updateTime });
      fixed++;
    } catch (err) {
      // Changed since it was read (a leave or a join mid-run): run again to pick it up.
      console.warn(`${goal.ref.path}: skipped, changed since read (${(err as Error).message})`);
      skipped++;
    }
  }
  console.log(
    `${goals.size} goals, ${linked} with circle links; ${write ? "fixed" : "would fix"} ${fixed}` +
      (skipped ? `, skipped ${skipped} (re-run)` : ""),
  );
};

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
