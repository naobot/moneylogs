import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { act, ReactNode } from "react";
import { createRoot, Root } from "react-dom/client";
import Menu, { MenuItem } from "@/components/Menu";
import Modal from "@/components/Modal";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.getElementById("modal-root")?.remove();
});

const render = (ui: ReactNode) => act(() => root.render(ui));
const trigger = () => document.querySelector<HTMLButtonElement>(".MenuTrigger")!;
const rows = () => Array.from(document.querySelectorAll<HTMLButtonElement>("[role=menuitem]"));
const row = (name: string) => rows().find((r) => r.textContent?.includes(name))!;
const key = (key: string) =>
  act(() => {
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  });

const Example = ({
  onDisplay = () => {},
  onTheme = () => {},
}: {
  onDisplay?: () => void;
  onTheme?: () => void;
}) => (
  <Menu
    aria-label="Menu"
    trigger={(props, open) => (
      <button type="button" {...props}>
        menu {open ? "▴" : "▾"}
      </button>
    )}
  >
    <MenuItem icon="eye" onSelect={onDisplay}>
      display
    </MenuItem>
    <MenuItem keepOpen onSelect={onTheme}>
      theme · paper
    </MenuItem>
    <MenuItem disabled onSelect={() => {}}>
      sign out
    </MenuItem>
  </Menu>
);

describe("Menu", () => {
  it("is a menu button: closed until pressed, then open on its first row", () => {
    render(<Example />);
    expect(trigger()).toHaveAttribute("aria-haspopup", "menu");
    expect(trigger()).toHaveAttribute("aria-expanded", "false");
    expect(rows()).toHaveLength(0);

    act(() => trigger().click());
    expect(trigger()).toHaveAttribute("aria-expanded", "true");
    expect(trigger()).toHaveTextContent("menu ▴");
    const menu = document.querySelector("[role=menu]")!;
    expect(menu).toHaveAttribute("aria-label", "Menu");
    expect(trigger()).toHaveAttribute("aria-controls", menu.id);
    expect(document.activeElement).toBe(row("display"));
  });

  it("closes when a row is chosen, giving focus back to the button", () => {
    const onDisplay = vi.fn();
    render(<Example onDisplay={onDisplay} />);
    act(() => trigger().click());
    act(() => row("display").click());
    expect(onDisplay).toHaveBeenCalledOnce();
    expect(rows()).toHaveLength(0);
    expect(document.activeElement).toBe(trigger());
  });

  it("stays open for a row that changes something in place", () => {
    const onTheme = vi.fn();
    render(<Example onTheme={onTheme} />);
    act(() => trigger().click());
    act(() => row("theme").click());
    expect(onTheme).toHaveBeenCalledOnce();
    expect(trigger()).toHaveAttribute("aria-expanded", "true");
  });

  it("moves between rows with the arrow keys, skipping disabled ones", () => {
    render(<Example />);
    act(() => trigger().click());
    key("ArrowDown");
    expect(document.activeElement).toBe(row("theme"));
    key("ArrowDown"); // sign out is disabled: back round to the top
    expect(document.activeElement).toBe(row("display"));
    key("ArrowUp");
    expect(document.activeElement).toBe(row("theme"));
    key("Home");
    expect(document.activeElement).toBe(row("display"));
    key("End");
    expect(document.activeElement).toBe(row("theme"));
  });

  it("closes on Escape and on a press outside", () => {
    render(<Example />);
    act(() => trigger().click());
    key("Escape");
    expect(rows()).toHaveLength(0);
    expect(document.activeElement).toBe(trigger());

    act(() => trigger().click());
    act(() => {
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    });
    expect(rows()).toHaveLength(0);
  });

  it("closes on Escape without closing the sheet it was opened from", () => {
    const onClose = vi.fn();
    render(
      <Modal isOpen onClose={onClose}>
        <Modal.Header title="manage" />
        <Modal.Body>
          <Example />
        </Modal.Body>
      </Modal>,
    );
    act(() => trigger().click());
    key("Escape");
    expect(rows()).toHaveLength(0);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("follows a controlled open state", () => {
    const onOpenChange = vi.fn();
    const Controlled = ({ open }: { open: boolean }) => (
      <Menu
        aria-label="Menu"
        open={open}
        onOpenChange={onOpenChange}
        trigger={(props) => <button type="button" {...props} />}
      >
        <MenuItem onSelect={() => {}}>display</MenuItem>
      </Menu>
    );
    render(<Controlled open />);
    expect(rows()).toHaveLength(1);
    act(() => trigger().click());
    expect(onOpenChange).toHaveBeenCalledWith(false);
    render(<Controlled open={false} />);
    expect(rows()).toHaveLength(0);
  });

  it("shows a busy row as disabled, with dots", () => {
    render(
      <Menu aria-label="Menu" open trigger={(props) => <button type="button" {...props} />}>
        <MenuItem busy onSelect={() => {}}>
          sign out
        </MenuItem>
      </Menu>,
    );
    expect(row("sign out")).toBeDisabled();
    expect(row("sign out")).toHaveAttribute("aria-busy", "true");
  });
});
