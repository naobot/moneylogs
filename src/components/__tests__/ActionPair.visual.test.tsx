import { describe, it, expect } from "vite-plus/test";
import ActionPair, { ActionPairButton } from "@/components/ActionPair";
import Button from "@/components/Button";
import Menu, { MenuItem } from "@/components/Menu";
import TextButton from "@/components/TextButton";
import { useVisualHarness } from "@/test/visual";

const noop = () => {};

/** The Action weight ladder: one main action, a light pair under it, quiet ways out. */
const Weights = ({ cheersOpen = false }: { cheersOpen?: boolean }) => (
  <div style={{ display: "flex", flexDirection: "column", gap: 12, minHeight: 300 }}>
    <Button text="send a gift" icon="gift" variant="primary" />
    <ActionPair aria-label="Nudge mika">
      <ActionPairButton onClick={noop}>poked ×3</ActionPairButton>
      <Menu
        aria-label="Cheer mika on"
        quiet
        open={cheersOpen}
        trigger={(props, open) => (
          <ActionPairButton {...props}>cheer {open ? "▴" : "▾"}</ActionPairButton>
        )}
      >
        <MenuItem onSelect={noop}>you&apos;ve got this</MenuItem>
        <MenuItem onSelect={noop}>proud of you</MenuItem>
      </Menu>
    </ActionPair>
    <div style={{ display: "flex", justifyContent: "space-between" }}>
      <TextButton onClick={noop}>ask me tomorrow</TextButton>
      <TextButton onClick={noop}>not this month</TextButton>
    </div>
    <div>
      <TextButton onClick={noop}>skip</TextButton>
      <TextButton onClick={noop}>re-roll knick-knack</TextButton>
      <TextButton onClick={noop} disabled>
        cancel
      </TextButton>
    </div>
  </div>
);

describe("ActionPair, TextButton (visual)", () => {
  const v = useVisualHarness();

  it("steps actions down by weight", async () => {
    v.render(<Weights />);
    expect(document.querySelectorAll(".ActionPair__action")).toHaveLength(2);
    await v.sizes("action weight");
  });

  it("inverts the half whose menu is open", async () => {
    v.render(<Weights cheersOpen />);
    await v.snapshot("action weight · cheer open");
  });

  it("is 44px tall on phones, frame included", async () => {
    await v.viewport({ width: 390, height: 844 });
    v.render(<Weights />);
    await v.settled();
    expect(document.querySelector(".ActionPair")!.getBoundingClientRect().height).toBe(44);
  });

  it("is 36px tall on wide screens, frame included", async () => {
    await v.viewport({ width: 1440, height: 900 });
    v.render(<Weights />);
    await v.settled();
    expect(document.querySelector(".ActionPair")!.getBoundingClientRect().height).toBe(36);
    await v.snapshot("action weight · wide");
  });

  it("themes them in night shift", async () => {
    v.night();
    v.render(<Weights />);
    await v.snapshot("action weight · night");
  });
});
