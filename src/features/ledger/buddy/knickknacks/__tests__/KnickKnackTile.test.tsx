import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { act, ReactNode } from "react";
import { createRoot, Root } from "react-dom/client";
import { getByRole } from "@testing-library/dom";
import KnickKnackTile, { Rarity } from "../KnickKnackTile";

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

describe("KnickKnackTile", () => {
  it("is a button with the art, the name and a private count, opening a closer look", () => {
    const onClick = vi.fn();
    render(<KnickKnackTile item="acorn" count={3} onClick={onClick} />);
    const tile = getByRole(container, "button");
    expect(tile).toHaveClass("KnickKnack");
    expect(tile).toHaveAttribute("aria-haspopup", "dialog");
    expect(tile.querySelector("svg.KnickKnack__art")).toHaveAccessibleName("acorn");
    expect(tile.querySelector(".KnickKnack__count")).toHaveTextContent("you have ×3");
    act(() => tile.click());
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("shows no count for one", () => {
    render(<KnickKnackTile item="acorn" count={1} />);
    expect(container.querySelector(".KnickKnack__count")).toBeNull();
  });

  it("when disabled, does nothing and says why", () => {
    const onClick = vi.fn();
    render(
      <KnickKnackTile item="copper_coin" state="disabled" reason="stays put" onClick={onClick} />,
    );
    const tile = getByRole(container, "button");
    expect(tile).toHaveAttribute("aria-disabled", "true");
    expect(tile).toHaveAttribute("title", "stays put");
    expect(tile).toHaveClass("KnickKnack--disabled");
    act(() => tile.click());
    expect(onClick).not.toHaveBeenCalled();
  });

  it("can be a wrapped gift with a note", () => {
    render(<KnickKnackTile item="holly" state="wrapped" note="your gift · not opened yet" />);
    expect(container.querySelector(".KnickKnack")).toHaveClass("KnickKnack--wrapped");
    expect(container.querySelector(".KnickKnack__note")).toHaveTextContent("not opened yet");
  });
});

describe("Rarity", () => {
  it("reads its UI word, with a star for unique and special", () => {
    render(
      <>
        <Rarity rarity="super_common" />
        <Rarity rarity="milestone" />
      </>,
    );
    const [everyday, unique] = Array.from(container.querySelectorAll(".Rarity"));
    expect(everyday).toHaveTextContent("rarity: everyday");
    expect(everyday.querySelector("img")).toBeNull();
    expect(unique).toHaveTextContent("rarity: unique");
    expect(unique).toHaveClass("Rarity--milestone");
    expect(unique.querySelector("img")).not.toBeNull();
  });
});
