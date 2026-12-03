import { describe, it, expect } from "vite-plus/test";
import { cachedFor, cellOf, clearBuddyLocal, keyFor, LOCAL_TTL_MS, seasonOf } from "../buddyLocal";

describe("seasonOf", () => {
  it("follows the meteorological seasons, flipped south of the equator", () => {
    const months = [12, 1, 3, 6, 9, 11];
    expect(months.map((m) => seasonOf(m, "north"))).toEqual([
      "winter",
      "winter",
      "spring",
      "summer",
      "autumn",
      "autumn",
    ]);
    expect(months.map((m) => seasonOf(m, "south"))).toEqual([
      "summer",
      "summer",
      "autumn",
      "winter",
      "spring",
      "spring",
    ]);
  });
});

describe("cachedFor", () => {
  const now = 1_000_000_000_000;
  const entry = {
    day: "2026-12-03",
    cell: "35.0_135.8",
    country: "JP",
    fetchedAt: now - 1000,
    data: {},
  };
  const ask = (
    raw: unknown,
    at = now,
    day = "2026-12-03",
    cell = "35.0_135.8",
    country: string | null = "JP",
  ) =>
    cachedFor(typeof raw === "string" ? raw : JSON.stringify(raw), {
      day,
      cell,
      country,
      now: at,
    });

  it("keeps an answer for the same day and city, for a few hours", () => {
    expect(ask(entry)).toEqual(entry);
    expect(ask(entry, entry.fetchedAt + LOCAL_TTL_MS)).toBeNull();
  });

  it("asks again on a new day or after moving", () => {
    expect(ask(entry, now, "2026-12-04")).toBeNull();
    expect(ask(entry, now, "2026-12-03", "43.7_-79.4")).toBeNull();
  });

  it("asks again after moving across a border within the same cell", () => {
    // Windsor, Canada and Detroit, United States share 42.3_-83.0, not holidays.
    const windsor = { ...entry, cell: "42.3_-83.0", country: "CA" };
    expect(ask(windsor, now, "2026-12-03", "42.3_-83.0", "CA")).toEqual(windsor);
    expect(ask(windsor, now, "2026-12-03", "42.3_-83.0", "US")).toBeNull();
    // Kept before the country was recorded: asked again once.
    const { country: _, ...older } = windsor;
    expect(ask(older, now, "2026-12-03", "42.3_-83.0", "CA")).toBeNull();
  });

  it("shrugs off nothing or junk", () => {
    expect(cachedFor(null, { day: "2026-12-03", cell: "x", country: null, now })).toBeNull();
    expect(ask("{not json")).toBeNull();
    expect(ask({ ...entry, fetchedAt: "soon" })).toBeNull();
  });

  it("names cells the way the server does", () => {
    expect(cellOf({ lat: 35, lon: 135.8 })).toBe("35.0_135.8");
    expect(cellOf({ lat: -33.9, lon: 151.2 })).toBe("-33.9_151.2");
  });
});

describe("clearBuddyLocal", () => {
  it("forgets every account's kept answer and nothing else", () => {
    window.localStorage.setItem(keyFor("a"), "{}");
    window.localStorage.setItem(keyFor("b"), "{}");
    window.localStorage.setItem("ML__theme", "night");
    clearBuddyLocal();
    expect(window.localStorage.getItem(keyFor("a"))).toBeNull();
    expect(window.localStorage.getItem(keyFor("b"))).toBeNull();
    expect(window.localStorage.getItem("ML__theme")).toBe("night");
    window.localStorage.clear();
  });
});
