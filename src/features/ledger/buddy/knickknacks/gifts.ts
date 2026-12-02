import { httpsCallable } from "firebase/functions";
import { functions } from "@/config/firebase-config";
import { KNICK_KNACK_IDS, KnickKnackId } from "./catalog";
import type { KnickKnackFind } from "./useUnseenFinds";

/**
 * A find can be given to a friend once you've seen it, gifts included (re-gifted), except
 * milestone knick-knacks (the ones that come with an achievement), which stay with
 * whoever earned them. Mirrors functions/src/giftsPlan.ts (canGift).
 */
export const isGiftable = (find: Pick<KnickKnackFind, "seenAt" | "source">): boolean =>
  find.seenAt != null && find.source !== "milestone";

const ms = (f: KnickKnackFind) => f.foundAt?.toMillis() ?? Number.MAX_SAFE_INTEGER;

/**
 * What you could give away: per item (in catalog order), the giftable finds, oldest
 * first. Giving an item hands over its oldest copy.
 */
export const giftableByItem = (finds: ReadonlyArray<KnickKnackFind>) => {
  const byItem = new Map<KnickKnackId, KnickKnackFind[]>();
  for (const find of [...finds].sort((a, b) => ms(a) - ms(b))) {
    if (!isGiftable(find)) continue;
    byItem.set(find.item, [...(byItem.get(find.item) ?? []), find]);
  }
  return KNICK_KNACK_IDS.filter((id) => byItem.has(id)).map((item) => ({
    item,
    finds: byItem.get(item)!,
  }));
};

const giftCallable = httpsCallable<{ findId: string; toUserDocId: string }, { ok: boolean }>(
  functions,
  "giftKnickKnack",
);

export const giftKnickKnack = (findId: string, toUserDocId: string) =>
  giftCallable({ findId, toUserDocId });

/**
 * The dashboard's "a gift is waiting" pop-up: who it's from (distinct givers, in the
 * order their gifts came) and how many there are, without saying what they are.
 */
export const giftTeaserLine = (givers: ReadonlyArray<string>, count: number): string => {
  const what = count > 1 ? `${count.toLocaleString()} things` : "something";
  if (givers.length <= 1) return `${givers[0] ?? "someone"} has sent you ${what}!`;
  const others = givers.length - 1;
  const who =
    givers.length === 2 ? `${givers[0]} and ${givers[1]}` : `${givers[0]} and ${others} others`;
  return `${who} have sent you ${what}!`;
};
