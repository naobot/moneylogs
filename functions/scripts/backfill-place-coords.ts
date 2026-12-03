// functions/scripts/backfill-place-coords.ts (run from functions/)
//
// One-off: give everyone who picked a city before the buddy's weather and holidays their
// private users/{id}.placeCoords (rounded to 0.1°) and placeCountry. New picks save these
// from the client (src/utils/placeCoords.ts); this covers the cities picked before.
//
// Only writes a match it can't get wrong. timezonePlace ("Kyoto, Japan", the picker's
// placeLabel) is matched against the bundled city list, kept to rows in the user's saved
// timezone, and skipped unless exactly one place is left (two Springfields in
// America/Chicago: skipped). A skipped user just doesn't get weather until they re-pick.
// Skips anyone who already has coordinates, so it's safe to re-run. Each write is
// conditional on the doc not having changed since it was read (a pick mid-run wins).
//
// Uses the Admin SDK with Application Default Credentials:
//   gcloud auth application-default login
//   npx tsx scripts/backfill-place-coords.ts            # dry run, prints counts
//   npx tsx scripts/backfill-place-coords.ts --write    # writes, and saves a manifest
//                                                       #   (backfill-place-coords-<time>.json)
//
// Undo:
//   npx tsx scripts/backfill-place-coords.ts --undo <manifest.json> [--write]
//     Clears the fields this backfill wrote, only where they're still what it wrote
//     (someone who has re-picked a city since keeps theirs).
//   npx tsx scripts/backfill-place-coords.ts --prune [--write]
//     Clears placeCoords/placeCountry/placeKey wherever they no longer fit timezonePlace (no place,
//     or no bundled place of that name at those coordinates). For after a rollback to a
//     client that changes the city without updating them.
//
// Against the emulator instead: FIRESTORE_EMULATOR_HOST=127.0.0.1:8888 npx tsx ...
import { readFileSync, writeFileSync } from "node:fs";
import { initializeApp } from "firebase-admin/app";
import {
  FieldValue,
  getFirestore,
  type DocumentSnapshot,
  type QueryDocumentSnapshot,
} from "firebase-admin/firestore";

declare const process: { argv: string[]; exit(code?: number): never };

const argv = process.argv.slice(2);
const write = argv.includes("--write");
const undoIdx = argv.indexOf("--undo");
const undoPath = undoIdx >= 0 ? argv[undoIdx + 1] : undefined;
const prune = argv.includes("--prune");
if (undoIdx >= 0 && !undoPath) {
  console.error("--undo needs the manifest path written by --write");
  process.exit(1);
}

type CityData = {
  tz: string[];
  countries: Record<string, string>;
  rows: [string, string, number, number][];
};
type Coords = { lat: number; lon: number };
type ManifestEntry = {
  uid: string;
  place: string;
  placeCoords: Coords;
  placeCountry: string;
  /** "label|timezone" the coordinates belong to (placeKeyOf in buddyLocalPlan.ts). */
  placeKey: string;
};

// Paths from functions/, where it's run.
const read = <T>(path: string): T => JSON.parse(readFileSync(path, "utf8")) as T;
const cities = read<CityData>("../src/data/cities.json");
const coords = read<[number, number][]>("../src/data/city-coords.json");

// Label → every row with that label (the picker shows same-named places apart by region,
// but only the label is saved).
const byLabel = new Map<string, number[]>();
cities.rows.forEach(([name, code], row) => {
  const label = `${name}, ${cities.countries[code] ?? code}`;
  const list = byLabel.get(label);
  if (list) list.push(row);
  else byLabel.set(label, [row]);
});

const coordsOf = (row: number): Coords | null => {
  const pair = coords[row];
  return pair ? { lat: pair[0] / 10, lon: pair[1] / 10 } : null;
};
const sameCoords = (a: unknown, b: Coords): boolean =>
  !!a && typeof a === "object" && (a as Coords).lat === b.lat && (a as Coords).lon === b.lon;

type Match = { row: number } | { skip: "not found" | "ambiguous" };

/** The one bundled place this label + timezone can mean, or why there isn't one. */
const matchPlace = (place: string, timezone: unknown): Match => {
  const rows = (byLabel.get(place) ?? []).filter((row) => coords[row]);
  if (!rows.length) return { skip: "not found" };
  // The saved zone has to agree, even for a one-place label: a different zone means the
  // label may be stale (or a same-named place since dropped from the bundle).
  const inZone = rows.filter((row) => cities.tz[cities.rows[row][3]] === timezone);
  if (inZone.length === 1) return { row: inZone[0] };
  return { skip: inZone.length ? "ambiguous" : "not found" };
};

initializeApp({ projectId: "moneylogs-89ebf" });
const db = getFirestore();

/** Update only if the doc hasn't changed since we read it; false if it had. */
const updateIfUnchanged = async (
  snap: DocumentSnapshot,
  data: Record<string, unknown>,
): Promise<boolean> => {
  try {
    await snap.ref.update(data, { lastUpdateTime: snap.updateTime! });
    return true;
  } catch (err) {
    if ((err as { code?: number }).code === 9) return false; // FAILED_PRECONDITION
    throw err;
  }
};

const CLEAR = {
  placeCoords: FieldValue.delete(),
  placeCountry: FieldValue.delete(),
  placeKey: FieldValue.delete(),
};
const suffix = write ? ": ✅ written" : " (dry run, pass --write to write)";

const backfill = async (users: QueryDocumentSnapshot[]) => {
  const manifest: ManifestEntry[] = [];
  const skipped: Record<string, string[]> = { "not found": [], ambiguous: [] };
  let changed = 0;
  for (const user of users) {
    const place = user.get("timezonePlace");
    if (typeof place !== "string" || !place || user.get("placeCoords")) continue;
    const match = matchPlace(place, user.get("timezone"));
    if ("skip" in match) {
      skipped[match.skip].push(place);
      continue;
    }
    const entry: ManifestEntry = {
      uid: user.id,
      place,
      placeCoords: coordsOf(match.row)!,
      placeCountry: cities.rows[match.row][1],
      placeKey: `${place}|${user.get("timezone")}`,
    };
    if (write) {
      const ok = await updateIfUnchanged(user, {
        placeCoords: entry.placeCoords,
        placeCountry: entry.placeCountry,
        placeKey: entry.placeKey,
      });
      if (!ok) {
        changed++;
        continue;
      }
    }
    manifest.push(entry);
  }
  if (write && manifest.length) {
    const path = `backfill-place-coords-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
    writeFileSync(path, JSON.stringify(manifest, null, 2));
    console.log(`Manifest (for --undo): ${path}`);
  }
  const list = (places: string[]) => (places.length ? ` (${[...new Set(places)].join("; ")})` : "");
  console.log(
    `${users.length} users, ${manifest.length} ${write ? "updated" : "to update"}` +
      `, ${skipped["not found"].length} not found${list(skipped["not found"])}` +
      `, ${skipped.ambiguous.length} ambiguous${list(skipped.ambiguous)}` +
      (changed ? `, ${changed} changed mid-run (left alone)` : "") +
      suffix,
  );
};

const undo = async (path: string) => {
  const manifest = read<ManifestEntry[]>(path);
  let cleared = 0;
  let kept = 0;
  for (const entry of manifest) {
    const snap = await db.collection("users").doc(entry.uid).get();
    if (
      !snap.exists ||
      !sameCoords(snap.get("placeCoords"), entry.placeCoords) ||
      snap.get("placeCountry") !== entry.placeCountry
    ) {
      kept++;
      continue;
    }
    if (write && !(await updateIfUnchanged(snap, CLEAR))) {
      kept++;
      continue;
    }
    cleared++;
  }
  console.log(
    `${manifest.length} in manifest, ${cleared} ${write ? "cleared" : "to clear"}, ` +
      `${kept} since re-picked or gone (left alone)${suffix}`,
  );
};

/**
 * Coordinates that no bundled place named timezonePlace, in the saved timezone, sits at.
 * The zone matters as it does in matchPlace: Portland, Oregon and Portland, Maine share a
 * label, and a client that changes the city without updating the coordinates still
 * updates the zone.
 */
const stale = (user: QueryDocumentSnapshot): boolean => {
  const place = user.get("timezonePlace");
  if (typeof place !== "string" || !place) return true;
  const saved = user.get("placeCoords");
  const timezone = user.get("timezone");
  // Saved for a different city or zone (an older client changed them): stale, whatever
  // the coordinates say.
  if (user.get("placeKey") !== `${place}|${timezone}`) return true;
  return !(byLabel.get(place) ?? []).some((row) => {
    const c = coordsOf(row);
    return (
      c &&
      sameCoords(saved, c) &&
      cities.rows[row][1] === user.get("placeCountry") &&
      cities.tz[cities.rows[row][3]] === timezone
    );
  });
};

const pruneStale = async (users: QueryDocumentSnapshot[]) => {
  const withCoords = users.filter(
    (u) => u.get("placeCoords") || u.get("placeCountry") || u.get("placeKey"),
  );
  let cleared = 0;
  for (const user of withCoords) {
    if (!stale(user)) continue;
    if (write && !(await updateIfUnchanged(user, CLEAR))) continue;
    cleared++;
  }
  console.log(
    `${withCoords.length} users with coordinates, ${cleared} stale ${
      write ? "cleared" : "to clear"
    }${suffix}`,
  );
};

const main = async () => {
  if (undoPath) return undo(undoPath);
  const users = (await db.collection("users").get()).docs;
  return prune ? pruneStale(users) : backfill(users);
};

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
