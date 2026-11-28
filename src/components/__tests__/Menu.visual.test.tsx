import { describe, it, expect } from "vite-plus/test";
import { act } from "react";
import Button from "@/components/Button";
import Menu, { MenuItem } from "@/components/Menu";
import RowButton from "@/components/RowButton";
import { useVisualHarness } from "@/test/visual";

const noop = () => {};

/** The caret menu (as in the nav, opened) and a quiet list of presets from a row button. */
const Menus = ({ quiet = false }: { quiet?: boolean }) => (
  // Room under the triggers: the menus float over it, and the shot is the scene's box.
  <div
    style={{
      display: "flex",
      justifyContent: "space-between",
      alignItems: "flex-start",
      minHeight: 260,
    }}
  >
    {quiet ? (
      <Menu
        aria-label="Cheer mika on"
        quiet
        open
        trigger={(props, open) => <RowButton {...props}>cheer {open ? "▴" : "▾"}</RowButton>}
      >
        <MenuItem onSelect={noop}>you've got this</MenuItem>
        <MenuItem onSelect={noop}>proud of you</MenuItem>
        <MenuItem onSelect={noop}>one day at a time</MenuItem>
      </Menu>
    ) : (
      <>
        <span />
        <Menu
          aria-label="Menu"
          align="end"
          open
          trigger={(props) => <Button variant="icon" icon="caret" title="Menu" {...props} />}
        >
          <MenuItem icon="eye" onSelect={noop}>
            display
          </MenuItem>
          <MenuItem icon="sun" keepOpen onSelect={noop}>
            theme · paper
          </MenuItem>
          <MenuItem icon="exit" onSelect={noop}>
            sign out
          </MenuItem>
        </Menu>
      </>
    )}
  </div>
);

describe("Menu (visual)", () => {
  const v = useVisualHarness();

  it("floats the caret menu under its inverted, flipped trigger", async () => {
    v.render(<Menus />);
    expect(document.querySelector(".MenuTrigger")).toHaveAttribute("aria-expanded", "true");
    await v.sizes("menu");
  });

  it("lists quiet presets with dotted rules", async () => {
    v.render(<Menus quiet />);
    await v.sizes("menu · quiet");
  });

  it("inverts the row under the pointer or keyboard", async () => {
    v.render(<Menus />);
    // The first row has focus on open; move it on so a middle row shows the state.
    act(() => document.querySelectorAll<HTMLElement>("[role=menuitem]")[1].focus());
    await v.snapshot("menu · row focused");
  });

  it("themes it in night shift", async () => {
    v.night();
    v.render(<Menus />);
    await v.snapshot("menu · night");
  });
});
