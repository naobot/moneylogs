import { describe, it, expect, afterEach, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import KnickKnackDetails from "../KnickKnackDetails";
import { KNICK_KNACKS, RARITY_LABELS } from "../catalog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement;

const render = (ui: React.ReactNode) => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(ui));
};

afterEach(() => {
  act(() => root?.unmount());
  host.remove();
  root = null;
});

const modal = () => document.querySelector<HTMLElement>(".KnickKnackDetails")!;
const buttons = () => Array.from(modal().querySelectorAll<HTMLButtonElement>("button"));

describe("KnickKnackDetails", () => {
  it("is a sheet named for it: the art large, the rarity and the buddy's line in a bubble", () => {
    const onClose = vi.fn();
    render(<KnickKnackDetails item="apple" onClose={onClose} />);
    expect(modal().querySelector(".Modal__header h2")!.textContent).toBe("apple");
    expect(modal().querySelector("svg")!.getAttribute("width")).toBe("128");
    const rarity = modal().querySelector(".KnickKnackDetails__rarity")!;
    expect(rarity.textContent).toBe("rarity: rare");
    expect(rarity).toHaveClass("Rarity", "Rarity--rare");
    expect(modal().querySelector(".Bubble")!.textContent).toBe(KNICK_KNACKS.apple.found);
    // Nothing to give from here: × and close, and no note.
    const close = buttons().find((b) => b.textContent === "close")!;
    act(() => close.click());
    expect(onClose).toHaveBeenCalled();
    expect(modal().querySelector(".KnickKnackSheet__note")).toBeNull();
  });

  it("says why an achievement's knick-knack can't be given", () => {
    render(<KnickKnackDetails item="copper_coin" stays onClose={() => {}} />);
    expect(modal().querySelector(".KnickKnackSheet__note")!.textContent).toBe(
      "earned with an achievement, so it stays with you.",
    );
  });

  it("shows how many after the name, only when more than one", () => {
    render(<KnickKnackDetails item="acorn" count={1} onClose={() => {}} />);
    expect(modal().querySelector("h2")!.textContent).toBe("acorn");
    act(() => root!.render(<KnickKnackDetails item="acorn" count={3} onClose={() => {}} />));
    expect(modal().querySelector("h2")!.textContent).toBe("acorn ×3");
  });

  it("names rarities everyday, uncommon, rare, unique and special", () => {
    expect(RARITY_LABELS).toEqual({
      super_common: "everyday",
      common: "uncommon",
      rare: "rare",
      milestone: "unique",
      special: "special",
    });
  });

  it("closes on a click away", () => {
    const onClose = vi.fn();
    render(<KnickKnackDetails item="acorn" onClose={onClose} />);
    act(() => modal().click());
    expect(onClose).not.toHaveBeenCalled();
    act(() => document.querySelector<HTMLElement>(".Modal__backdrop")!.click());
    expect(onClose).toHaveBeenCalled();
  });

  it("shows a give button only when there's a way to give", () => {
    const onGive = vi.fn();
    render(<KnickKnackDetails item="acorn" onGive={onGive} onClose={() => {}} />);
    act(() =>
      buttons()
        .find((b) => /give one/i.test(b.textContent ?? ""))!
        .click(),
    );
    expect(onGive).toHaveBeenCalled();
  });
});

describe("find lines", () => {
  it("start each sentence with a capital", () => {
    for (const { found } of Object.values(KNICK_KNACKS)) {
      expect(found[0]).toBe(found[0].toUpperCase());
      // Sentence ends (". ", "! ", "? ") are followed by a capital, and "i" is "I".
      expect(found).not.toMatch(/[.!?] [a-z]/);
      expect(found).not.toMatch(/\bi\b|\bi'/);
    }
  });
});
