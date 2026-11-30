import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { act, ReactNode } from "react";
import { createRoot, Root } from "react-dom/client";
import { getByRole } from "@testing-library/dom";
import ActionPair, { ActionPairButton } from "@/components/ActionPair";
import Menu, { MenuItem } from "@/components/Menu";
import TextButton from "@/components/TextButton";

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
});

const render = (ui: ReactNode) => act(() => root.render(ui));

describe("ActionPair", () => {
  it("is a named group of two buttons", () => {
    const poke = vi.fn();
    render(
      <ActionPair aria-label="Nudge mika">
        <ActionPairButton onClick={poke}>poked ×3</ActionPairButton>
        <ActionPairButton>cheer ▾</ActionPairButton>
      </ActionPair>,
    );
    const group = getByRole(container, "group", { name: "Nudge mika" });
    const buttons = group.querySelectorAll("button");
    expect(buttons).toHaveLength(2);
    expect(buttons[0]).toHaveAttribute("type", "button");
    act(() => buttons[0].click());
    expect(poke).toHaveBeenCalledOnce();
  });

  it("takes a menu as its second half, the trigger marked open while it shows", () => {
    render(
      <ActionPair aria-label="Nudge mika">
        <ActionPairButton>poke</ActionPairButton>
        <Menu
          aria-label="Cheer mika on"
          trigger={(props) => <ActionPairButton {...props}>cheer ▾</ActionPairButton>}
        >
          <MenuItem onSelect={() => {}}>proud of you</MenuItem>
        </Menu>
      </ActionPair>,
    );
    const cheer = getByRole(container, "button", { name: "cheer ▾" });
    expect(cheer).toHaveClass("ActionPair__action", "MenuTrigger");
    act(() => cheer.click());
    expect(cheer).toHaveAttribute("aria-expanded", "true");
    expect(document.querySelector("[role=menu]")).toHaveAccessibleName("Cheer mika on");
  });
});

describe("TextButton", () => {
  it("is a plain button with its words as its name", () => {
    const onClick = vi.fn();
    render(<TextButton onClick={onClick}>ask me tomorrow</TextButton>);
    const button = getByRole(container, "button", { name: "ask me tomorrow" });
    expect(button).toHaveClass("TextButton");
    expect(button).toHaveAttribute("type", "button");
    act(() => button.click());
    expect(onClick).toHaveBeenCalledOnce();
  });
});
