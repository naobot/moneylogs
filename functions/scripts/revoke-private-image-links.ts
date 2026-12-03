// functions/scripts/revoke-private-image-links.ts (run from functions/)
//
// One-off, after switching on config/app.revokeImageLinks: revoke the image links of
// every log that was already made private (visibility signed_in or members) before
// that, as revokeLogImageLinks does for each change from then on. Safe to re-run.
//
// Uses the Admin SDK with Application Default Credentials:
//   gcloud auth application-default login
//   npx tsx scripts/revoke-private-image-links.ts            # dry run: lists the logs
//   npx tsx scripts/revoke-private-image-links.ts --write    # rotates their tokens
//
// Against the emulators: FIRESTORE_EMULATOR_HOST=127.0.0.1:8888
//   FIREBASE_STORAGE_EMULATOR_HOST=127.0.0.1:9199 npx tsx ...
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { imageLinkRevocationOn, rotateLogImageTokens } from "../src/revokeLogImageLinks";

declare const process: { argv: string[]; exit(code?: number): never };

const write = process.argv.includes("--write");

initializeApp({
  projectId: "moneylogs-89ebf",
  storageBucket: "moneylogs-89ebf.firebasestorage.app",
});

const main = async () => {
  if (write && !(await imageLinkRevocationOn())) {
    console.log(
      "config/app.revokeImageLinks isn't on yet: switch it on first (see revokeLogImageLinks.ts).",
    );
    process.exit(1);
  }
  const logs = await getFirestore()
    .collection("log_groups")
    .where("visibility", "in", ["signed_in", "members"])
    .get();
  console.log(`${logs.size} private log(s).`);
  let failures = 0;
  for (const log of logs.docs) {
    console.log(`  ${log.id} (${log.get("visibility")})`);
    if (write) failures += await rotateLogImageTokens(log.id);
  }
  if (!write) console.log("Dry run: nothing changed. Re-run with --write.");
  else console.log(failures ? `${failures} file(s) failed: re-run.` : "Done.");
  process.exit(failures ? 1 : 0);
};

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
