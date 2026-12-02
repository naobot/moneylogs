import { describe, it, expect, vi } from "vite-plus/test";
import type { Timestamp } from "firebase/firestore";

vi.mock("@/config/firebase-config", () => ({ functions: {} }));
vi.mock("firebase/functions", () => ({ httpsCallable: () => vi.fn() }));

import { giftableByItem, giftTeaserLine, isGiftable } from "../gifts";
import type { KnickKnackFind } from "../useUnseenFinds";

const ts = (ms: number) => ({ toMillis: () => ms }) as Timestamp;
let n = 0;
const find = (item: string, ms: number, extra: Partial<KnickKnackFind> = {}) =>
  ({
    id: `f${n++}`,
    item,
    ledgerId: "l1",
    foundAt: ts(ms),
    seenAt: ts(ms + 1),
    ...extra,
  }) as KnickKnackFind;

describe("isGiftable", () => {
  it("only seen finds, gifts included", () => {
    expect(isGiftable(find("acorn", 1))).toBe(true);
    expect(isGiftable(find("acorn", 1, { seenAt: null }))).toBe(false);
    expect(isGiftable(find("acorn", 1, { source: "gift", giftedBy: "mina" }))).toBe(true);
    expect(isGiftable(find("acorn", 1, { source: "gift", seenAt: null }))).toBe(false);
  });

  it("lets special knick-knacks be given", () => {
    expect(isGiftable(find("mini_robot_charm", 1, { source: "special" }))).toBe(true);
  });

  it("keeps coins with whoever earned them", () => {
    expect(isGiftable(find("copper_coin", 1, { source: "milestone" }))).toBe(false);
  });
});

describe("giftableByItem", () => {
  it("groups giftable finds by item in catalog order, oldest first", () => {
    const old = find("acorn", 1);
    const newer = find("acorn", 5);
    const result = giftableByItem([
      newer,
      find("pinecone", 3),
      old,
      find("holly", 2, { source: "gift" }),
      find("daisy", 2, { seenAt: null }),
      find("copper_coin", 2, { source: "milestone" }),
    ]);
    expect(result.map((r) => r.item)).toEqual(["acorn", "pinecone", "holly"]);
    expect(result[0].finds).toEqual([old, newer]);
  });
});

describe("giftTeaserLine", () => {
  it("names who it's from and how many, never what", () => {
    expect(giftTeaserLine(["Mina"], 1)).toBe("Mina has sent you something!");
    expect(giftTeaserLine(["Mina"], 2)).toBe("Mina has sent you 2 things!");
    expect(giftTeaserLine(["Mina", "Ken"], 3)).toBe("Mina and Ken have sent you 3 things!");
    expect(giftTeaserLine(["Mina", "Ken", "Sol"], 3)).toBe(
      "Mina and 2 others have sent you 3 things!",
    );
    expect(giftTeaserLine(["a forest spirit"], 3)).toBe("a forest spirit has sent you 3 things!");
  });
});
