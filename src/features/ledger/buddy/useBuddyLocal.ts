import { useEffect, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "@/config/firebase-config";
import { useCurrentUser } from "@/contexts";
import { storage } from "@/platform";
import { boundPlace } from "@/utils/placeCoords";
import { BuddyLocal, Cached, cachedFor, cellOf, keyFor } from "./buddyLocal";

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
  const place = boundPlace(user);
  const enabled = !!place && user?.buddyLocal !== false;
  const cell = place ? cellOf(place.coords) : "";
  const country = place?.country ?? null;
  const userDocId = user?.id ?? "";
  const [fetched, setFetched] = useState<Cached | null>(null);

  const kept = enabled
    ? cachedFor(storage.get(keyFor(userDocId)), { day: today, cell, country, now })
    : null;
  const stale = enabled && !kept;

  useEffect(() => {
    if (!stale || !userDocId) return;
    const flight = `${userDocId}:${cell}:${country}:${today}`;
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
        const entry: Cached = { day: today, cell, country, fetchedAt: Date.now(), data };
        storage.set(keyFor(userDocId), JSON.stringify(entry));
        if (!cancelled) setFetched(entry);
      })
      // Best-effort: the buddy just doesn't mention the weather today.
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [stale, userDocId, cell, country, today]);

  if (!enabled) return null;
  if (kept) return kept.data;
  return fetched && fetched.day === today && fetched.cell === cell && fetched.country === country
    ? fetched.data
    : null;
};
