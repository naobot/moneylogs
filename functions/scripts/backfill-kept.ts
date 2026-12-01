// functions/scripts/backfill-kept.ts (run from functions/)
//
// One-off: fill users/{id}.knickKnacksKept, the private list of every knick-knack item
// someone has ever kept, which the drawer's collection view shows (kept / had once /
// not found yet). New keeps are added by the mirrorShelf Cloud Function; this covers
// everything from before it was deployed: the finds people still have, plus what they
// gave away (each gift's copy names its giver in giftedBy). Additive and safe to re-run.
//
// Uses the Admin SDK with Application Default Credentials:
//   gcloud auth application-default login
//   npx tsx scripts/backfill-kept.ts            # dry run, prints counts
//   npx tsx scripts/backfill-kept.ts --write    # writes
//
// Against the emulator instead: FIRESTORE_EMULATOR_HOST=127.0.0.1:8888 npx tsx ...
import { initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";

declare const process: { argv: string[]; exit(code?: number): never };

const write = process.argv.includes("--write");

initializeApp({ projectId: "moneylogs-89ebf" });
const db = getFirestore();

const main = async () => {
  const users = await db.collection("users").get();
  const kept = new Map<string, Set<string>>();
  const add = (userId: string, item: unknown) => {
    if (typeof item !== "string") return;
    if (!kept.has(userId)) kept.set(userId, new Set());
    kept.get(userId)!.add(item);
  };

  // One pass over everyone's finds: kept ones count for their owner, and every gift
  // counts for its giver (a giver can only give what they'd kept).
  for (const user of users.docs) {
    const finds = await user.ref.collection("knickknacks").get();
    for (const find of finds.docs) {
      if (find.get("seenAt") != null) add(user.id, find.get("item"));
      const giver = find.get("giftedBy");
      if (find.get("source") === "gift" && typeof giver === "string") add(giver, find.get("item"));
    }
  }

  const known = new Set(users.docs.map((u) => u.id));
  let updated = 0;
  for (const user of users.docs) {
    const items = kept.get(user.id);
    if (!items?.size) continue;
    const have = new Set((user.get("knickKnacksKept") ?? []) as string[]);
    const missing = [...items].filter((i) => !have.has(i));
    if (!missing.length) continue;
    updated++;
    if (write) await user.ref.update({ knickKnacksKept: FieldValue.arrayUnion(...missing) });
  }
  // Givers whose user doc is gone (deleted accounts, the forest spirit) are skipped.
  const skipped = [...kept.keys()].filter((id) => !known.has(id)).length;
  console.log(
    `${users.size} users, ${updated} to update, ${skipped} givers without a user doc skipped${
      write ? ": ✅ written" : " (dry run, pass --write to write)"
    }`,
  );
};

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
