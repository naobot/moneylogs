import { describe, it, expect } from "vite-plus/test";
import { hemisphereOf, seasonOf } from "../seasons";
import { findableIn, KNICK_KNACKS } from "../catalog";

/** Super-common finds turn up in every season, after the seasonal ones. */
const ALL_YEAR = ["mushroom", "pebble", "feather"];

describe("hemisphereOf", () => {
  it.each([
    ["Australia/Sydney", "south"],
    ["Pacific/Auckland", "south"],
    ["America/Argentina/Buenos_Aires", "south"],
    ["America/Santiago", "south"],
    ["Africa/Johannesburg", "south"],
    ["America/Toronto", "north"],
    ["Asia/Tokyo", "north"],
    ["Mars/Olympus_Mons", "north"],
  ])("%s → %s", (tz, hemisphere) => {
    expect(hemisphereOf(tz)).toBe(hemisphere);
  });

  it("counts a missing timezone as north", () => {
    expect(hemisphereOf(undefined)).toBe("north");
    expect(hemisphereOf(null)).toBe("north");
    expect(hemisphereOf("")).toBe("north");
  });
});

describe("seasonOf", () => {
  it("follows the northern calendar", () => {
    expect([1, 3, 6, 9, 12].map((m) => seasonOf(m))).toEqual([
      "winter",
      "spring",
      "summer",
      "autumn",
      "winter",
    ]);
  });

  it("is six months on in the south", () => {
    expect([1, 4, 7, 10].map((m) => seasonOf(m, "south"))).toEqual([
      "summer",
      "autumn",
      "winter",
      "spring",
    ]);
  });
});

describe("findableIn", () => {
  it("turns up the autumn set in a northern October", () => {
    expect(findableIn({ today: "2027-10-28", timezone: "America/Toronto" }).sort()).toEqual(
      [
        "acorn",
        "apple",
        "chestnut",
        "maple_leaf",
        "osmanthus",
        "persimmon",
        "pinecone",
        ...ALL_YEAR,
      ].sort(),
    );
  });

  it("turns up the winter set, and the pinecone, in a northern January", () => {
    expect(findableIn({ today: "2027-01-28", timezone: "America/Toronto" })).toEqual([
      "pinecone",
      "persimmon",
      "pine_branch",
      "holly",
      "snowdrop",
      ...ALL_YEAR,
    ]);
  });

  it("flips for the southern hemisphere", () => {
    expect(findableIn({ today: "2027-10-28", timezone: "Australia/Sydney" })).toEqual([
      "cherry_blossom",
      "tulip",
      "lilac",
      ...ALL_YEAR,
    ]);
    expect(findableIn({ today: "2027-01-28", timezone: "Australia/Sydney" })).toEqual([
      "daisy",
      "sunflower",
      "dragonfly",
      ...ALL_YEAR,
    ]);
    expect(findableIn({ today: "2027-04-28", timezone: "Australia/Sydney" }).sort()).toEqual(
      [
        "acorn",
        "apple",
        "chestnut",
        "maple_leaf",
        "osmanthus",
        "persimmon",
        "pinecone",
        ...ALL_YEAR,
      ].sort(),
    );
  });

  it("adds the candy cane from 1 to 26 December, by date, in both hemispheres", () => {
    for (const timezone of ["America/Toronto", "Australia/Sydney"]) {
      for (const today of ["2026-12-01", "2026-12-24", "2026-12-26"])
        expect(findableIn({ today, timezone })).toContain("candy_cane");
      for (const today of ["2026-11-30", "2026-12-27", "2027-01-15"])
        expect(findableIn({ today, timezone })).not.toContain("candy_cane");
    }
    // Alongside the season's own finds, not instead of them.
    expect(findableIn({ today: "2026-12-10", timezone: "America/Toronto" })).toEqual(
      expect.arrayContaining(["holly", "pine_branch", "candy_cane", ...ALL_YEAR]),
    );
  });

  it("turns up the super-common finds in every season, both hemispheres", () => {
    for (const timezone of ["America/Toronto", "Australia/Sydney"])
      for (let month = 1; month <= 12; month++)
        expect(
          findableIn({ today: `2027-${String(month).padStart(2, "0")}-28`, timezone }),
        ).toEqual(expect.arrayContaining(ALL_YEAR));
    for (const id of ALL_YEAR)
      expect(KNICK_KNACKS[id as keyof typeof KNICK_KNACKS].rarity).toBe("super_common");
  });
});
