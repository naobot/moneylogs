import { describe, it } from "vite-plus/test";
import KnickKnackTile, { MysteryTile, Rarity } from "../KnickKnackTile";
import { useVisualHarness } from "@/test/visual";

const noop = () => {};

/**
 * The KnickKnack board: tiles in a drawer grid (counts, giving mode, wrapped, and the
 * collection view's had once and not found yet), and the rarity ladder.
 */
const Board = () => (
  <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fill, minmax(88px, 1fr))",
        gap: 8,
      }}
    >
      <KnickKnackTile item="acorn" count={3} onClick={noop} />
      <KnickKnackTile item="persimmon" onClick={noop} />
      <KnickKnackTile item="mushroom" count={5} onClick={noop} />
      <KnickKnackTile
        item="copper_coin"
        state="disabled"
        reason="Knick-knacks that come with an achievement stay with whoever earned them."
      />
      <KnickKnackTile
        item="holly"
        state="wrapped"
        note="your gift · not opened yet"
        onClick={noop}
      />
      <KnickKnackTile item="maple_leaf" state="hadOnce" onClick={noop} />
      <MysteryTile />
    </div>
    <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
      <Rarity rarity="super_common" />
      <Rarity rarity="common" />
      <Rarity rarity="rare" />
      <Rarity rarity="milestone" />
      <Rarity rarity="special" />
    </div>
  </div>
);

describe("KnickKnack tile + Rarity (visual)", () => {
  const v = useVisualHarness();

  it("draws tiles and the rarity ladder", async () => {
    v.render(<Board />);
    await v.sizes("knick-knack tiles");
  });

  it("themes them in night shift", async () => {
    v.night();
    v.render(<Board />);
    await v.snapshot("knick-knack tiles · night");
  });
});
