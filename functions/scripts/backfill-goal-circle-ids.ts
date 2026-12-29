// functions/scripts/backfill-goal-circle-ids.ts (run from functions/)
//
// One-off: goals made in a circle before goals and circles were separated carry one
// `circleId`. Now a goal lists its circles in `circleIds` (functions/src/circlePlan.ts), so
// this moves each `circleId` into `circleIds: [circleId]` and deletes `circleId`.
//
// Everything reads both shapes (goalCircleIds), so this is tidying up and can run any time
// after the functions + rules deploy. It finds the goals through circles' member docs (each
// names its goal), since there's no collection-group index on circleId. Goals that already
// have `circleIds` are skipped, so it's safe to re-run. Each write only goes through if the
// goal hasn't changed since it was read.
//
// Uses the Admin SDK with Application Default Credentials:
//   gcloud auth application-default login
//   npx tsx scripts/backfill-goal-circle-ids.ts            # dry run, prints what it would do
//   npx tsx scripts/backfill-goal-circle-ids.ts --write    # writes
//
// Against the emulator instead: FIRESTORE_EMULATOR_HOST=127.0.0.1:8888 npx tsx ...
import { initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";

declare const process: { argv: string[]; exit(code?: number): never };

const write = process.argv.slice(2).includes("--write");

initializeApp({ projectId: "moneylogs-89ebf" });
const db = getFirestore();

const main = async () => {
  const circles = await db.collection("circles").get();
  let seen = 0;
  let moved = 0;
  let skipped = 0;
  for (const circle of circles.docs) {
    const members = await circle.ref.collection("members").get();
    for (const member of members.docs) {
      const goalId = member.get("goalId");
      if (typeof goalId !== "string" || !goalId) continue;
      const ref = db.collection("users").doc(member.id).collection("goals").doc(goalId);
      const goal = await ref.get();
      seen++;
      const circleId = goal.get("circleId");
      if (!goal.exists || typeof circleId !== "string" || !circleId) continue;
      if (Array.isArray(goal.get("circleIds"))) {
        // Both: the array is the one that's kept up to date.
        console.log(`${ref.path}: has circleIds already; dropping circleId`);
      } else {
        console.log(`${ref.path}: circleId ${circleId} → circleIds [${circleId}]`);
      }
      if (!write) {
        moved++;
        continue;
      }
      try {
        await ref.update(
          {
            ...(Array.isArray(goal.get("circleIds")) ? {} : { circleIds: [circleId] }),
            circleId: FieldValue.delete(),
          },
          { lastUpdateTime: goal.updateTime },
        );
        moved++;
      } catch (err) {
        // Changed since it was read (a leave or a join mid-run): run again to pick it up.
        console.warn(`${ref.path}: skipped, changed since read (${(err as Error).message})`);
        skipped++;
      }
    }
  }
  console.log(
    `${circles.size} circles, ${seen} member goals; ${write ? "moved" : "would move"} ${moved}` +
      (skipped ? `, skipped ${skipped} (re-run)` : ""),
  );
};

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
