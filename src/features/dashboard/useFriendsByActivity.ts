import { useEffect, useMemo, useState } from "react";
import { httpsCallable } from "firebase/functions";

import { functions } from "@/config/firebase-config";
import { useCurrentUser } from "@/contexts";
import { useFriendships } from "@/hooks/useFriendships";
import { storage } from "@/platform";
import type { Nudge } from "@/features/nudges/nudges";
import type { AppNotification } from "@/types/notification";
import { orderFriends } from "@/utils/friends";
import { reportError } from "@/utils/reportError";

const friendsByActivityCallable = httpsCallable<void, { friends: string[] }>(
  functions,
  "friendsByActivity",
);

/** The last order fetched on this device, per signed-in uid. */
export const orderCacheKey = (uid: string) => `ML__friends_order_${uid}`;

/** How long a cached order is used as-is, without asking the server again. */
export const ORDER_FRESH_MS = 30 * 60 * 1000;

/**
 * `at` is when the order was asked for. `heard` keeps friends heard from since (a poke,
 * a gift…), time by id, so they stay up front after a poke is read and deleted.
 */
export type CachedOrder = { at: number; order: string[]; heard?: Record<string, number> };

const isHeard = (value: unknown): value is Record<string, number> =>
  !!value &&
  typeof value === "object" &&
  Object.values(value).every((t) => typeof t === "number" && Number.isFinite(t));

/** The cached order for `uid`, or undefined when there's none or it's malformed. */
export const readCachedOrder = (uid: string): CachedOrder | undefined => {
  const value = storage.getJSON<CachedOrder>(orderCacheKey(uid));
  return value &&
    typeof value.at === "number" &&
    Array.isArray(value.order) &&
    value.order.every((id) => typeof id === "string") &&
    (value.heard === undefined || isHeard(value.heard))
    ? value
    : undefined;
};

export const isFresh = (cached: CachedOrder, now: number) =>
  now - cached.at >= 0 && now - cached.at < ORDER_FRESH_MS;

/** The latest time per id across `sources`, keeping only times after `since`. */
export const heardAfter = (
  since: number,
  ...sources: Iterable<[string, number]>[]
): Map<string, number> => {
  const out = new Map<string, number>();
  for (const source of sources)
    for (const [id, t] of source) if (t > since && t > (out.get(id) ?? 0)) out.set(id, t);
  return out;
};

/**
 * Remembers who you've heard from in the stored order, dropping anything the order
 * already covers. Does nothing without a stored order.
 */
export const rememberHeard = (uid: string, heardFrom: ReadonlyMap<string, number>) => {
  const stored = readCachedOrder(uid);
  if (!stored) return;
  const heard = heardAfter(stored.at, Object.entries(stored.heard ?? {}), heardFrom);
  const before = stored.heard ?? {};
  const changed =
    heard.size !== Object.keys(before).length || [...heard].some(([id, t]) => before[id] !== t);
  if (changed)
    storage.setJSON(orderCacheKey(uid), {
      ...stored,
      heard: Object.fromEntries(heard),
    } satisfies CachedOrder);
};

/** One request per uid at a time, shared by every mount (StrictMode, quick re-visits). */
const inFlight = new Map<string, Promise<CachedOrder>>();

const fetchOrder = (uid: string): Promise<CachedOrder> => {
  const pending = inFlight.get(uid);
  if (pending) return pending;
  // Stamped with when it was asked for: anything heard after that may not be in it yet.
  const at = Date.now();
  const request = friendsByActivityCallable()
    .then((result) => {
      const previous = readCachedOrder(uid)?.heard ?? {};
      const fetched: CachedOrder = {
        at,
        order: result.data.friends,
        heard: Object.fromEntries(heardAfter(at, Object.entries(previous))),
      };
      storage.setJSON(orderCacheKey(uid), fetched);
      return fetched;
    })
    .finally(() => inFlight.delete(uid));
  inFlight.set(uid, request);
  return request;
};

/**
 * Who you've heard from, and when (latest per user doc id): their pokes and cheers, and
 * inbox notifications with them as the actor (a gift, comment, reaction, invite, friend
 * request or acceptance). Only friends count once this is used to order them.
 */
export const heardFromIn = (
  notifications: ReadonlyArray<AppNotification>,
  nudges: ReadonlyMap<string, Pick<Nudge, "at">>,
): Map<string, number> => {
  const out = new Map<string, number>();
  const note = (id: string, t: number | undefined) => {
    if (t !== undefined && Number.isFinite(t) && t > (out.get(id) ?? 0)) out.set(id, t);
  };
  for (const n of notifications)
    if ("actorId" in n && typeof n.actorId === "string") note(n.actorId, n.createdAt?.toMillis());
  for (const [id, nudge] of nudges) note(id, nudge.at?.toMillis());
  return out;
};

const NOBODY: ReadonlyMap<string, number> = new Map();

/**
 * Your friends, most recently around first (worked out server-side; only the order comes
 * back). Membership stays live; the order is cached on the device:
 * - fresh cache (under 30 min) that knows all your friends: used as-is, no call;
 * - stale cache, or one missing a friend added since: shown straight away, and refreshed
 *   quietly for the next visit;
 * - no cache: the list waits for the call, which starts as soon as the uid is known when
 *   a cache says you had friends, rather than after the friendships query.
 * On top of the order, friends heard from since it was asked for (`heardFrom`: a poke,
 * a gift, a comment… time by user doc id) go first, then friends it doesn't know yet,
 * since both were plainly just around.
 * If the order can't be fetched, friends show in their usual order.
 */
export const useFriendsByActivity = (heardFrom: ReadonlyMap<string, number> = NOBODY) => {
  const { user } = useCurrentUser();
  const uid = user?.userId;
  const { friends, uidOf, isLoading: friendsLoading } = useFriendships();
  const hasFriends = friends.length > 0;

  // Read once per uid: a refresh only lands in storage, for the next visit.
  const cached = useMemo(() => (uid ? readCachedOrder(uid) : undefined), [uid]);
  // Only filled when there was no cache to show: undefined while waiting, null on failure.
  const [fetched, setFetched] = useState<CachedOrder | null | undefined>(undefined);

  // With a cache this is settled on mount, so it asks once per visit at most.
  const shouldFetch = !!uid && (!!cached || hasFriends);
  // A friend the cached order doesn't know: added since, so it's out of date.
  const missesFriend = useMemo(() => {
    if (!cached) return false;
    const known = new Set(cached.order);
    return friends.some((id) => !known.has(id));
  }, [cached, friends]);

  useEffect(() => {
    if (!uid || !shouldFetch || (cached && isFresh(cached, Date.now()) && !missesFriend)) return;
    let cancelled = false;
    fetchOrder(uid)
      .then((result) => {
        if (!cancelled && !cached) setFetched(result);
      })
      .catch((err: unknown) => {
        // The list still shows, in the cached or usual order.
        reportError(err, { feature: "friends", action: "order_friends", level: "warning" });
        if (!cancelled && !cached) setFetched(null);
      });
    return () => {
      cancelled = true;
    };
  }, [uid, cached, shouldFetch, missesFriend]);

  // Everyone heard from on this visit, so a poke that's read (and deleted) keeps its place.
  const [visit, setVisit] = useState<{ uid?: string; heard: ReadonlyMap<string, number> }>({
    heard: NOBODY,
  });
  const visitHeard = visit.uid === uid ? visit.heard : NOBODY;
  if ([...heardFrom].some(([id, t]) => t > (visitHeard.get(id) ?? 0)))
    setVisit({ uid, heard: heardAfter(-Infinity, visitHeard, heardFrom) });

  useEffect(() => {
    if (uid && heardFrom.size > 0) rememberHeard(uid, heardFrom);
  }, [uid, heardFrom]);

  const base = cached ?? fetched ?? null;
  const heardSince = useMemo(
    () => heardAfter(base?.at ?? -Infinity, Object.entries(base?.heard ?? {}), visitHeard),
    [base, visitHeard],
  );

  return {
    friends: orderFriends(friends, base?.order ?? null, heardSince),
    uidOf,
    isLoading: friendsLoading || (hasFriends && !cached && fetched === undefined),
  };
};
