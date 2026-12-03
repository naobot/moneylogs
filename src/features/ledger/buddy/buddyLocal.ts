import { useEffect, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "@/config/firebase-config";
import { useCurrentUser } from "@/contexts";
import { storage } from "@/platform";

/**
 * Weather and public holidays where the person lives, for the buddy's day lines. The
 * server (functions/src/buddyLocal.ts) looks them up from the city saved on the user doc
 * and answers in words; this device keeps the answer for a few hours so the buddy doesn't
 * ask on every visit.
 */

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

type Cached = { day: string; cell: string; fetchedAt: number; data: BuddyLocal | null };

const keyFor = (userDocId: string) => `ML__buddy_local_${userDocId}`;

export const cellOf = ({ lat, lon }: { lat: number; lon: number }) =>
  `${lat.toFixed(1)}_${lon.toFixed(1)}`;

/** A kept answer still holds for the same day and city, for a few hours. */
export const cachedFor = (
  raw: string | null,
  { day, cell, now }: { day: string; cell: string; now: number },
): Cached | null => {
  try {
    const cached = JSON.parse(raw ?? "null") as Cached | null;
    if (!cached || cached.day !== day || cached.cell !== cell) return null;
    if (typeof cached.fetchedAt !== "number" || now - cached.fetchedAt >= LOCAL_TTL_MS) {
      return null;
    }
    return cached;
  } catch {
    return null;
  }
};

const buddyLocalDay = httpsCallable<void, BuddyLocal | null>(functions, "buddyLocalDay");

// Several buddies can be on screen (or mount together); one request serves them all.
const inFlight = new Map<string, Promise<BuddyLocal | null>>();

/**
 * Today's weather and holidays for the person's city, or null: no city, turned off in
 * /me, not loaded yet, or the lookup failed (the server reports its own failures). Never
 * holds the buddy up: its other lines don't wait for this.
 */
export const useBuddyLocal = (today: string, now: number): BuddyLocal | null => {
  const { user } = useCurrentUser();
  const coords = user?.placeCoords;
  const enabled = !!coords && user?.buddyLocal !== false;
  const cell = coords ? cellOf(coords) : "";
  const userDocId = user?.id ?? "";
  const [fetched, setFetched] = useState<Cached | null>(null);

  const kept = enabled
    ? cachedFor(storage.get(keyFor(userDocId)), { day: today, cell, now })
    : null;
  const stale = enabled && !kept;

  useEffect(() => {
    if (!stale || !userDocId) return;
    const flight = `${userDocId}:${cell}:${today}`;
    let request = inFlight.get(flight);
    if (!request) {
      request = buddyLocalDay()
        .then((result) => result.data ?? null)
        .finally(() => inFlight.delete(flight));
      inFlight.set(flight, request);
    }
    let cancelled = false;
    request
      .then((data) => {
        const entry: Cached = { day: today, cell, fetchedAt: Date.now(), data };
        storage.set(keyFor(userDocId), JSON.stringify(entry));
        if (!cancelled) setFetched(entry);
      })
      // Best-effort: the buddy just doesn't mention the weather today.
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [stale, userDocId, cell, today]);

  if (!enabled) return null;
  if (kept) return kept.data;
  return fetched && fetched.day === today && fetched.cell === cell ? fetched.data : null;
};
