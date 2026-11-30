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

  it("slides back on screen when it grows at the right edge", async () => {
    // Opened from a trigger at the screen's right edge, then grown (a cheers list
    // opening) by a row that can't wrap: the panel slides back on screen, whole.
    const Growing = ({ long }: { long: boolean }) => (
      <div style={{ display: "flex", justifyContent: "flex-end", minHeight: 200 }}>
        <Menu
          aria-label="Cheer mika on"
          quiet
          open
          trigger={(props) => <RowButton {...props}>mika</RowButton>}
        >
          <MenuItem onSelect={noop}>proud</MenuItem>
          {long && (
            <MenuItem onSelect={noop}>
              <span style={{ whiteSpace: "nowrap" }}>one day at a time, you've got this</span>
            </MenuItem>
          )}
        </Menu>
      </div>
    );
    v.render(<Growing long={false} />);
    await v.settled();
    v.render(<Growing long />);
    await v.settled();
    const panel = document.querySelector<HTMLElement>(".Popover")!;
    const { left, right } = panel.getBoundingClientRect();
    expect(left).toBeGreaterThanOrEqual(7);
    expect(right).toBeLessThanOrEqual(window.innerWidth - 7);
    expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth);
    await v.snapshot("menu · grown at the right edge");
  });

  it("themes it in night shift", async () => {
    v.night();
    v.render(<Menus />);
    await v.snapshot("menu · night");
  });
});
