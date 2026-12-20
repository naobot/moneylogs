// functions/scripts/backfill-repeat-entry-schedules.ts (run from functions/)
//
// One-off: an entry added with "repeat" set in the add form was saved before its
// schedule existed, so it has no scheduleId and shows the fixed-cost pin, not ↻ like the
// entries the schedule logs after it. The add form now marks it (PR #450); this marks the
// ones from before.
//
// For each schedule, the entry it repeats (repeatedEntryFor): its owner's, in its
// category, unmarked plain spending logged within 5 minutes before the schedule.
//   - "after": the schedule has `after` (only the add form sets it), on that day. Sure.
//   - "timing": no `after` (rules from before it, or a schedule set up from Categories
//     just after logging the same amount by hand): same amount and currency. Listed
//     apart in the dry run; pass --timing to mark these too.
// Schedules matching no entry, or several, are left alone (listed). An entry claimed by
// two schedules goes to neither.
//
// Marking an entry is what the add form now does: scheduleId and updatedAt only. Its
// month recomputes as after any edit; being scheduled, it earns or undoes nothing
// (isScheduledEntry). Safe to re-run: marked entries are skipped.
//
// Uses the Admin SDK with Application Default Credentials:
//   gcloud auth application-default login
//   vpx scripts/backfill-repeat-entry-schedules.ts                  # dry run: lists matches
//   vpx scripts/backfill-repeat-entry-schedules.ts --write          # marks the "after" ones
//   vpx scripts/backfill-repeat-entry-schedules.ts --write --timing # and the "timing" ones
//
// Against the emulator instead: FIRESTORE_EMULATOR_HOST=127.0.0.1:8888 vpx ...
import { initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore, Timestamp } from "firebase-admin/firestore";
import { RepeatCandidate, repeatedEntryFor } from "../src/schedulePlan";

declare const process: { argv: string[]; exit(code?: number): never };

const write = process.argv.includes("--write");
const withTiming = process.argv.includes("--timing");

initializeApp({ projectId: "moneylogs-89ebf" });
const db = getFirestore();

const millis = (t: unknown): number | null => (t instanceof Timestamp ? t.toMillis() : null);

type Found = {
  path: string;
  scheduleId: string;
  entryId: string;
  by: "after" | "timing";
  what: string;
};

const main = async () => {
  const schedules = await db.collectionGroup("schedules").get();
  const found: Found[] = [];
  const unmatched: string[] = [];
  for (const schedule of schedules.docs) {
    const ledgerRef = schedule.ref.parent.parent;
    const createdAtMs = millis(schedule.get("createdAt"));
    if (!ledgerRef || ledgerRef.parent.id !== "ledgers" || createdAtMs === null) continue;
    const categoryId = schedule.get("categoryId") as string;
    // Ids outlive renames (a "food" id may now be named "Subscriptions"): show the name.
    const categories = ((await ledgerRef.get()).get("categories") ?? []) as Array<{
      id?: string;
      name?: string;
    }>;
    const name = categories.find((c) => c.id === categoryId)?.name ?? "?";
    const what = `${ledgerRef.id}/${schedule.id} (${schedule.get("label")}, in "${name}" [${categoryId}])`;
    // Equality on one field: no composite index needed. The rest is filtered here.
    const entries = await ledgerRef
      .collection("entries")
      .where("categoryId", "==", categoryId)
      .get();
    const match = repeatedEntryFor(
      {
        categoryId,
        ownerUid: schedule.get("ownerUid") as string,
        after: (schedule.get("after") as string | undefined) ?? undefined,
        amount: schedule.get("amount") as number,
        currency: schedule.get("currency") as string,
        createdAtMs,
      },
      entries.docs.map((d): RepeatCandidate => ({
        ...d.data(),
        id: d.id,
        createdAtMs: millis(d.get("createdAt")),
      })),
    );
    if (match.entryId === null) {
      if (match.reason === "ambiguous")
        unmatched.push(`${what}: several fit (${match.candidates.join(", ")})`);
      continue;
    }
    found.push({
      path: `ledgers/${ledgerRef.id}/entries/${match.entryId}`,
      scheduleId: schedule.id,
      entryId: match.entryId,
      by: match.by,
      what,
    });
  }

  // An entry two schedules both claim goes to neither.
  const claims = new Map<string, number>();
  for (const f of found) claims.set(f.path, (claims.get(f.path) ?? 0) + 1);
  const clear = found.filter((f) => claims.get(f.path) === 1);
  for (const f of found.filter((f) => claims.get(f.path)! > 1))
    unmatched.push(`${f.what}: its entry ${f.entryId} is claimed by another schedule too`);

  const byAfter = clear.filter((f) => f.by === "after");
  const byTiming = clear.filter((f) => f.by === "timing");
  console.log(`${schedules.size} schedules.`);
  console.log(`\n${byAfter.length} matched by their after day:`);
  for (const f of byAfter) console.log(`  ${f.what} → ${f.entryId}`);
  console.log(
    `\n${byTiming.length} matched by timing and amount only${withTiming ? "" : " (pass --timing to mark)"}:`,
  );
  for (const f of byTiming) console.log(`  ${f.what} → ${f.entryId}`);
  if (unmatched.length) {
    console.log(`\n${unmatched.length} left alone:`);
    for (const line of unmatched) console.log(`  ${line}`);
  }

  const toMark = withTiming ? clear : byAfter;
  if (!write) {
    console.log(`\nDry run: ${toMark.length} would be marked. Pass --write to mark them.`);
    return;
  }
  for (const f of toMark) {
    await db.doc(f.path).update({
      scheduleId: f.scheduleId,
      updatedAt: FieldValue.serverTimestamp(),
    });
  }
  console.log(`\n✅ ${toMark.length} entries marked.`);
};

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
