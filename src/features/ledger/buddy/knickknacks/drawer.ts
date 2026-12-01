import { KNICK_KNACK_IDS, KnickKnackId } from "./catalog";
import type { KnickKnackFind } from "./useUnseenFinds";

export type DrawerSlot = { item: KnickKnackId; count: number; firstFoundMs: number };

const ms = (f: KnickKnackFind) => f.foundAt?.toMillis() ?? Number.MAX_SAFE_INTEGER;

/**
 * What the knick-knack drawer shows:
 * - kept: one slot per item you've seen, in the order you first got it, with how many
 *   you have;
 * - waiting: finds your budget buddy hasn't shown you yet, oldest first, from any log
 *   or none. The drawer reveals them itself, without saying what they are first;
 * - gifts: gifts from friends you haven't unwrapped yet, oldest first.
 * Finds for items this build doesn't know (a newer catalog) are left out until it updates.
 */
export const drawerContents = (finds: ReadonlyArray<KnickKnackFind>) => {
  const known = new Set<string>(KNICK_KNACK_IDS);
  const slots = new Map<KnickKnackId, DrawerSlot>();
  const waiting: KnickKnackFind[] = [];
  const gifts: KnickKnackFind[] = [];

  for (const find of [...finds].sort((a, b) => ms(a) - ms(b))) {
    if (!known.has(find.item)) continue;
    if (!find.seenAt) {
      (find.source === "gift" ? gifts : waiting).push(find);
      continue;
    }
    const slot = slots.get(find.item);
    if (slot) slot.count += 1;
    else slots.set(find.item, { item: find.item, count: 1, firstFoundMs: ms(find) });
  }

  return { kept: [...slots.values()], waiting, gifts };
};

/** One place in the whole collection: something you have, had once, or haven't found. */
export type CollectionSlot =
  | { item: KnickKnackId; state: "kept"; count: number }
  | { item: KnickKnackId; state: "hadOnce" }
  | { item: KnickKnackId; state: "unknown" };

/**
 * The whole catalog as your collection, in catalog order (like a collection book, where
 * a gap sits says a little about what goes there): kept items with how many you have,
 * items you've kept before but don't have now (given away: `everKept` is the private
 * users.knickKnacksKept list), and the rest not found yet. What's in the drawer always
 * counts as kept, even before `everKept` catches up. Ids this build doesn't know are
 * left out.
 */
export const collectionOf = (
  kept: ReadonlyArray<Pick<DrawerSlot, "item" | "count">>,
  everKept: ReadonlyArray<string> = [],
) => {
  const counts = new Map(kept.map((s) => [s.item, s.count]));
  const had = new Set(everKept);
  const slots: CollectionSlot[] = KNICK_KNACK_IDS.map((item) => {
    const count = counts.get(item);
    if (count) return { item, state: "kept", count };
    return { item, state: had.has(item) ? "hadOnce" : "unknown" };
  });
  return {
    slots,
    /** Items you've ever had, kept now or not. */
    foundCount: slots.filter((s) => s.state !== "unknown").length,
    total: slots.length,
  };
};
