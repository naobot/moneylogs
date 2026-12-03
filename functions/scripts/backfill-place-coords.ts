// functions/scripts/backfill-place-coords.ts (run from functions/)
//
// One-off: give everyone who picked a city before the buddy's weather and holidays their
// private users/{id}.placeCoords (rounded to 0.1°) and placeCountry. New picks save these
// from the client (src/utils/placeCoords.ts); this covers the cities picked before.
// It matches timezonePlace ("Kyoto, Japan", the picker's placeLabel) against the bundled
// city list, biggest place first, as the picker ranks them. Skips anyone who already has
// coordinates, so it's safe to re-run.
//
// Uses the Admin SDK with Application Default Credentials:
//   gcloud auth application-default login
//   npx tsx scripts/backfill-place-coords.ts            # dry run, prints counts
//   npx tsx scripts/backfill-place-coords.ts --write    # writes
//
// Against the emulator instead: FIRESTORE_EMULATOR_HOST=127.0.0.1:8888 npx tsx ...
import { readFileSync } from "node:fs";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

declare const process: { argv: string[]; exit(code?: number): never };

const write = process.argv.includes("--write");

type CityData = {
  countries: Record<string, string>;
  rows: [string, string, number, number][];
};

// Paths from functions/, where it's run.
const read = <T>(path: string): T => JSON.parse(readFileSync(path, "utf8")) as T;
const cities = read<CityData>("../src/data/cities.json");
const coords = read<[number, number][]>("../src/data/city-coords.json");

// Label → first (biggest) row with that label.
const byLabel = new Map<string, number>();
cities.rows.forEach(([name, code], row) => {
  const label = `${name}, ${cities.countries[code] ?? code}`;
  if (!byLabel.has(label)) byLabel.set(label, row);
});

initializeApp({ projectId: "moneylogs-89ebf" });
const db = getFirestore();

const main = async () => {
  const users = await db.collection("users").get();
  let updated = 0;
  const unmatched: string[] = [];
  for (const user of users.docs) {
    const place = user.get("timezonePlace");
    if (typeof place !== "string" || !place || user.get("placeCoords")) continue;
    const row = byLabel.get(place);
    if (row === undefined || !coords[row]) {
      unmatched.push(place);
      continue;
    }
    const [lat, lon] = coords[row];
    updated++;
    if (write) {
      await user.ref.update({
        placeCoords: { lat: lat / 10, lon: lon / 10 },
        placeCountry: cities.rows[row][1],
      });
    }
  }
  console.log(
    `${users.size} users, ${updated} to update, ${unmatched.length} places not found${
      unmatched.length ? ` (${[...new Set(unmatched)].join("; ")})` : ""
    }${write ? ": ✅ written" : " (dry run, pass --write to write)"}`,
  );
};

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
