import { describe, it, expect } from "vite-plus/test";
import KnickKnackCollection from "../KnickKnackCollection";
import { collectionOf } from "@/features/ledger/buddy/knickknacks/drawer";
import { PHONE, useVisualHarness } from "@/test/visual";

const WIDE = { width: 1440, height: 900 };
const noop = () => {};

/** A drawer a few seasons in: some kept, a couple given away, the rest still out there. */
const midway = collectionOf(
  [
    { item: "acorn", count: 3 },
    { item: "mushroom", count: 5 },
    { item: "pebble", count: 1 },
    { item: "persimmon", count: 1 },
    { item: "copper_coin", count: 1 },
  ],
  ["acorn", "mushroom", "pebble", "persimmon", "copper_coin", "maple_leaf", "holly"],
);
const fresh = collectionOf([]);

describe("KnickKnack collection (visual)", () => {
  const v = useVisualHarness();

  it("shows kept, had once and still out there", async () => {
    await v.viewport(PHONE);
    v.render(<KnickKnackCollection {...midway} onView={noop} onClose={noop} />);
    await v.settled();
    expect(document.querySelectorAll(".KnickKnack--hadOnce")).toHaveLength(2);
    await v.sizes("knick-knack collection");
  });

  it("is all ? for a new drawer", async () => {
    await v.viewport(PHONE);
    v.render(<KnickKnackCollection {...fresh} onView={noop} onClose={noop} />);
    await v.settled();
    await v.sizes("knick-knack collection empty");
  });

  it("sits in a wider box on big screens", async () => {
    await v.viewport(WIDE);
    v.render(<KnickKnackCollection {...midway} onView={noop} onClose={noop} />);
    await v.settled();
    await v.snapshot("knick-knack collection wide");
  });

  it("themes it in night shift", async () => {
    await v.viewport(PHONE);
    v.night();
    v.render(<KnickKnackCollection {...midway} onView={noop} onClose={noop} />);
    await v.settled();
    await v.snapshot("knick-knack collection · night");
  });
});
