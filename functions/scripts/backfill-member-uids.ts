// functions/scripts/backfill-member-uids.ts (run from functions/)
//
// One-off: fill log_groups/{id}.memberUids, the auth-uid copy of `members` that the
// rules check for visibility and the dashboard queries by. The syncLogMemberUids Cloud
// Function keeps it current from then on, but only fires when a log is written, so
// this covers every log from before it was deployed. Recomputed from `members` and
// safe to re-run. Run it after deploying functions and before deploying the rules that
// rely on memberUids.
//
// Uses the Admin SDK with Application Default Credentials:
//   gcloud auth application-default login
//   npx tsx scripts/backfill-member-uids.ts            # dry run, prints counts
//   npx tsx scripts/backfill-member-uids.ts --write    # writes
//
// Against the emulator instead: FIRESTORE_EMULATOR_HOST=127.0.0.1:8888 npx tsx ...
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { memberDocIds, memberUidsUpdate } from "../src/logMemberUidsPlan";
import { uidsOfUserDocs } from "../src/syncLogMemberUids";

declare const process: { argv: string[]; exit(code?: number): never };

const write = process.argv.includes("--write");

initializeApp({ projectId: "moneylogs-89ebf" });
const db = getFirestore();

const main = async () => {
  const logs = await db.collection("log_groups").get();
  let pending = 0;
  let missingUsers = 0;
  for (const log of logs.docs) {
    const uids = await uidsOfUserDocs(db, memberDocIds(log.get("members")));
    missingUsers += uids.filter((uid) => !uid).length;
    const next = memberUidsUpdate(log.get("memberUids"), uids);
    if (!next) continue;
    pending++;
    if (write) await log.ref.update({ memberUids: next });
  }
  console.log(
    `${logs.size} logs; ${pending} ${write ? "updated" : "to update"}; ` +
      `${missingUsers} member refs with no user doc (left out).`,
  );
  if (!write && pending) console.log("Dry run: nothing written. Re-run with --write.");
  process.exit(0);
};

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
