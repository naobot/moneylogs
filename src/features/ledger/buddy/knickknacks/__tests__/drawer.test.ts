import { describe, it, expect } from "vite-plus/test";
import type { Timestamp } from "firebase/firestore";
import { collectionOf, drawerContents } from "../drawer";
import { KNICK_KNACK_IDS } from "../catalog";
import type { KnickKnackFind } from "../useUnseenFinds";

const ts = (ms: number) => ({ toMillis: () => ms }) as Timestamp;
let n = 0;
const find = (item: string, foundMs: number, seen = true, ledgerId = "l1"): KnickKnackFind =>
  ({
    id: `f${n++}`,
    item,
    ledgerId,
    foundAt: ts(foundMs),
    seenAt: seen ? ts(foundMs + 1) : null,
  }) as KnickKnackFind;

describe("drawerContents", () => {
  it("is empty with no finds", () => {
    expect(drawerContents([])).toEqual({ kept: [], waiting: [], gifts: [] });
  });

  it("keeps one slot per item, in the order first found, with counts", () => {
    const { kept } = drawerContents([
      find("acorn", 300),
      find("holly", 100),
      find("acorn", 200),
      find("acorn", 400),
    ]);
    expect(kept).toEqual([
      { item: "holly", count: 1, firstFoundMs: 100 },
      { item: "acorn", count: 3, firstFoundMs: 200 },
    ]);
  });

  it("keeps finds the buddy hasn't shown yet wrapped, oldest first, from any log or none", () => {
    const tulip = find("tulip", 200, false, "l1");
    const daisy = find("daisy", 300, false, "l2");
    const leaf = { ...find("heart_leaf", 150, false), ledgerId: null } as KnickKnackFind;
    const { kept, waiting } = drawerContents([find("acorn", 100), daisy, tulip, leaf]);
    expect(kept.map((s) => s.item)).toEqual(["acorn"]);
    expect(waiting).toEqual([leaf, tulip, daisy]);
  });

  it("leaves out items this build doesn't know yet", () => {
    expect(drawerContents([find("moon_rock", 100), find("moon_rock", 200, false)])).toEqual({
      kept: [],
      waiting: [],
      gifts: [],
    });
  });

  it("keeps unwrapped gifts apart from the buddy's finds", () => {
    const wrapped = {
      ...find("holly", 50, false, "l1"),
      ledgerId: null,
      source: "gift",
      giftedBy: "mina",
    } as KnickKnackFind;
    const opened = { ...wrapped, id: "opened", seenAt: ts(60) } as KnickKnackFind;
    const { kept, waiting, gifts } = drawerContents([wrapped, opened, find("acorn", 10, false)]);
    expect(gifts).toEqual([wrapped]);
    expect(waiting.map((f) => f.item)).toEqual(["acorn"]);
    expect(kept).toEqual([{ item: "holly", count: 1, firstFoundMs: 50 }]);
  });
});

describe("collectionOf", () => {
  const stateOf = (c: ReturnType<typeof collectionOf>, item: string) =>
    c.slots.find((s) => s.item === item);

  it("lists the whole catalog, in catalog order, all unknown for a new drawer", () => {
    const c = collectionOf([]);
    expect(c.slots.map((s) => s.item)).toEqual(KNICK_KNACK_IDS);
    expect(c.slots.every((s) => s.state === "unknown")).toBe(true);
    expect(c.foundCount).toBe(0);
    expect(c.total).toBe(KNICK_KNACK_IDS.length);
  });

  it("marks kept items with counts, and ones given away as had once", () => {
    const c = collectionOf([{ item: "acorn", count: 2 }], ["acorn", "holly"]);
    expect(stateOf(c, "acorn")).toEqual({ item: "acorn", state: "kept", count: 2 });
    expect(stateOf(c, "holly")).toEqual({ item: "holly", state: "hadOnce" });
    expect(stateOf(c, "daisy")?.state).toBe("unknown");
    expect(c.foundCount).toBe(2);
  });

  it("counts what's in the drawer even when the kept list hasn't caught up", () => {
    const c = collectionOf([{ item: "pebble", count: 1 }], undefined);
    expect(stateOf(c, "pebble")?.state).toBe("kept");
    expect(c.foundCount).toBe(1);
  });

  it("ignores ids this build doesn't know", () => {
    const c = collectionOf([], ["from_a_newer_catalog"]);
    expect(c.total).toBe(KNICK_KNACK_IDS.length);
    expect(c.foundCount).toBe(0);
  });
});
