// functions/scripts/repair-goal-circle-links.ts (run from functions/)
//
// Repairs goals' circle links and circle members' outcomes. Safe whichever functions
// revision is live, so it can run after the deploy, mid-deploy, or after a rollback and
// the redeploy that follows.
//
// Open goals:
// - A link is live while that circle's member doc for the goal's owner names this goal.
//   One without (a leave handled by a revision that only knew the legacy `circleId`, as can
//   happen mid-deploy or after a rollback) would keep the goal's days locked and its delete
//   blocked with no circle left to leave, so it's dropped from `circleIds`, or `circleId`.
// - `circleLedgerId` is set while a live link is left, and removed when none is.
// - A live legacy `circleId` stays as it is. Everything reads it (goalCircleIds), and an
//   older revision's closer finds the circle only through it.
//
// Closed goals keep their links as history. A member doc that names the goal but has no
// outcome (the goal closed by a revision that couldn't see that circle) gets it from the
// goal's result, as closeDueGoal writes it.
//
// It reads every goal (no index needed; goals are few). Safe to re-run: anything already
// right is skipped, and each write only goes through if the doc hasn't changed since read.
//
// Uses the Admin SDK with Application Default Credentials:
//   gcloud auth application-default login
//   npx tsx scripts/repair-goal-circle-links.ts            # dry run, prints what it would do
//   npx tsx scripts/repair-goal-circle-links.ts --write    # writes
//
// Against the emulator instead: FIRESTORE_EMULATOR_HOST=127.0.0.1:8888 npx tsx ...
import { initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { circleShare, goalCircleIds } from "../src/circlePlan";

declare const process: { argv: string[]; exit(code?: number): never };

const write = process.argv.slice(2).includes("--write");

initializeApp({ projectId: "moneylogs-89ebf" });
const db = getFirestore();

const sameIds = (a: string[], b: unknown) =>
  Array.isArray(b) && a.length === b.length && a.every((id, i) => b[i] === id);

let fixed = 0;
let skipped = 0;

const apply = async (
  ref: FirebaseFirestore.DocumentReference,
  update: Record<string, unknown>,
  readAt: FirebaseFirestore.Timestamp,
) => {
  if (!write) {
    fixed++;
    return;
  }
  try {
    await ref.update(update, { lastUpdateTime: readAt });
    fixed++;
  } catch (err) {
    // Changed since it was read (a leave, join or close mid-run): run again to pick it up.
    console.warn(`${ref.path}: skipped, changed since read (${(err as Error).message})`);
    skipped++;
  }
};

const main = async () => {
  const goals = await db.collectionGroup("goals").get();
  let linked = 0;
  for (const goal of goals.docs) {
    const owner = goal.ref.parent.parent;
    if (!owner || owner.parent.id !== "users") continue;
    const data = goal.data();
    const listed = goalCircleIds(data);
    if (!listed.length) continue;
    linked++;
    const members = await Promise.all(
      listed.map((id) =>
        db.collection("circles").doc(id).collection("members").doc(owner.id).get(),
      ),
    );
    const live = members.filter((m) => m.exists && m.get("goalId") === goal.id);

    if (data.result) {
      const { status, spent, limit } = data.result as {
        status: string;
        spent: number;
        limit: number | null;
      };
      for (const member of live) {
        if (member.get("outcome") !== undefined) continue;
        console.log(`${member.ref.path}: outcome ${status} (from ${goal.ref.path})`);
        await apply(
          member.ref,
          { outcome: status, share: status === "void" ? null : circleShare(spent, limit) },
          member.updateTime!,
        );
      }
      continue;
    }

    const liveIds = new Set(live.map((m) => m.ref.parent.parent!.id));
    const dropped = listed.filter((id) => !liveIds.has(id));
    const update: Record<string, unknown> = {};
    if (typeof data.circleId === "string" && !liveIds.has(data.circleId))
      update.circleId = FieldValue.delete();
    if (Array.isArray(data.circleIds)) {
      const ids = (data.circleIds as unknown[]).filter(
        (id): id is string => typeof id === "string" && liveIds.has(id),
      );
      if (!sameIds(ids, data.circleIds)) update.circleIds = ids;
    }
    const ledgerId = liveIds.size ? data.ledgerId : undefined;
    if (ledgerId !== data.circleLedgerId)
      update.circleLedgerId = ledgerId === undefined ? FieldValue.delete() : ledgerId;
    if (!Object.keys(update).length) continue;
    console.log(
      `${goal.ref.path}: circles [${[...liveIds].join(", ")}]` +
        (dropped.length ? `, dropped [${dropped.join(", ")}] (not a member)` : "") +
        ("circleLedgerId" in update ? `, circleLedgerId ${ledgerId ?? "removed"}` : ""),
    );
    await apply(goal.ref, update, goal.updateTime);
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
