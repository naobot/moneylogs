/**
 * Weather and public holidays where the person lives, for the buddy's day lines. The
 * server (functions/src/buddyLocal.ts) looks them up from the city saved on the user doc
 * and answers in words; this device keeps the answer for a few hours so the buddy doesn't
 * ask on every visit (useBuddyLocal.ts).
 *
 * Pure on purpose: buddyMood imports it, and the share cards import buddyMood, so nothing
 * here may pull in Firebase.
 */

import { storage } from "@/platform/storage";

export type Sky = "clear" | "cloudy" | "fog" | "rain" | "snow" | "storm";
export type Temp = "freezing" | "cold" | "mild" | "warm" | "hot";
export type DayWeather = { sky: Sky; temp: Temp; wet: boolean };

/** What buddyLocalDay answers (functions/src/buddyLocalPlan.ts BuddyLocal). */
export type BuddyLocal = {
  weather?: { today?: DayWeather; tomorrow?: DayWeather };
  holiday?: { today?: string; tomorrow?: string };
};

export type Hemisphere = "north" | "south";
export type Season = "winter" | "spring" | "summer" | "autumn";

/** Meteorological seasons: Dec–Feb is winter up north and summer down south. */
export const seasonOf = (month: number, hemisphere: Hemisphere): Season => {
  const north: Season[] = ["winter", "spring", "summer", "autumn"];
  const season = north[Math.floor((month % 12) / 3)];
  if (hemisphere === "north") return season;
  return north[(north.indexOf(season) + 2) % 4];
};

/** How long an answer is kept on this device (the server caches the forecast as long). */
export const LOCAL_TTL_MS = 3 * 60 * 60 * 1000;

/** One kept answer: for one day, place (cell + country, as holidays go by country) and account. */
export type Cached = {
  day: string;
  cell: string;
  country: string | null;
  fetchedAt: number;
  data: BuddyLocal | null;
};

const KEY_PREFIX = "ML__buddy_local_";

export const keyFor = (userDocId: string) => `${KEY_PREFIX}${userDocId}`;

/**
 * Forget every account's kept answer on this device: it holds a rough location (the
 * city's ~10 km cell and country), which shouldn't outlive the session on a shared device.
 */
export const clearBuddyLocal = (): void => {
  storage.removeWithPrefix(KEY_PREFIX);
};

export const cellOf = ({ lat, lon }: { lat: number; lon: number }) =>
  `${lat.toFixed(1)}_${lon.toFixed(1)}`;

/** A kept answer still holds for the same day and city, for a few hours. */
export const cachedFor = (
  raw: string | null,
  { day, cell, country, now }: { day: string; cell: string; country: string | null; now: number },
): Cached | null => {
  try {
    const cached = JSON.parse(raw ?? "null") as Cached | null;
    // Windsor and Detroit share a cell but not holidays; an answer kept from before the
    // country was recorded doesn't match either, so it's asked again once.
    if (!cached || cached.day !== day || cached.cell !== cell) return null;
    if (cached.country !== country) return null;
    if (typeof cached.fetchedAt !== "number" || now - cached.fetchedAt >= LOCAL_TTL_MS) {
      return null;
    }
    return cached;
  } catch {
    return null;
  }
};
