import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import Avatar from "../Avatar";
import { SANTA_HAT_TAP_MS } from "@/utils/santaHat";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const GRID = Array.from({ length: 30 }, (_, y) => (y === 15 ? "#".repeat(30) : ".".repeat(30)));

describe("Avatar santa hat", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    vi.useRealTimers();
  });

  const on = (
    date: string,
    size: 15 | 30 | 60 = 30,
    avatar: string[] | null = GRID,
    name = "Momo",
  ) => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(new Date(`${date}T12:00:00`));
    act(() => root.render(<Avatar avatar={avatar} name={name} size={size} />));
    return container.querySelector("svg, span")!;
  };

  it("brings a hat (shown on hover) from 1 to 26 December", () => {
    for (const date of ["2026-12-01", "2026-12-21"]) {
      const svg = on(date);
      expect(svg).toHaveClass("Avatar--hat");
      // Two plain paths, swapped by CSS: no mask to repaint.
      expect(svg.querySelectorAll(".Avatar__plain")).toHaveLength(1);
      expect(svg.querySelectorAll(".Avatar__hat")).toHaveLength(1);
      expect(svg.querySelector("mask, [mask]")).toBeNull();
      // On whole cells: no half-pixel edges.
      expect(svg.querySelector(".Avatar__hat")!.getAttribute("d")).not.toMatch(/\.\d/);
    }
  });

  it("has no hat the rest of the year", () => {
    for (const date of ["2026-11-30", "2026-12-22", "2027-06-01"]) {
      const svg = on(date);
      expect(svg).not.toHaveClass("Avatar--hat");
      expect(svg.querySelector(".Avatar__hat, .Avatar__plain")).toBeNull();
    }
  });

  it("puts it on pixel initials too, but not the mini avatar or a text initial", () => {
    expect(on("2026-12-10", 30, null)).toHaveClass("Avatar--hat");
    expect(on("2026-12-10", 15).querySelector(".Avatar__hat")).toBeNull();
    // No pixel glyph for it: the initial is plain text in a box.
    expect(on("2026-12-10", 30, null, "さくら")).not.toHaveClass("Avatar--hat");
  });

  const press = (el: Element, pointerType: string) => {
    const event = new Event("pointerdown", { bubbles: true });
    Object.defineProperty(event, "pointerType", { value: pointerType });
    act(() => {
      el.dispatchEvent(event);
    });
  };

  it("puts it on for a moment when tapped, since touch can't hover", () => {
    const svg = on("2026-12-10");
    expect(svg).not.toHaveClass("Avatar--hat-on");
    press(svg.querySelector("path")!, "touch");
    expect(svg).toHaveClass("Avatar--hat-on");
    act(() => {
      vi.advanceTimersByTime(SANTA_HAT_TAP_MS - 100);
    });
    // Tapping again keeps it on for another moment.
    press(svg, "touch");
    act(() => {
      vi.advanceTimersByTime(SANTA_HAT_TAP_MS - 100);
    });
    expect(svg).toHaveClass("Avatar--hat-on");
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(svg).not.toHaveClass("Avatar--hat-on");
  });

  it("leaves a mouse to hover", () => {
    const svg = on("2026-12-10");
    press(svg, "mouse");
    expect(svg).not.toHaveClass("Avatar--hat-on");
  });

  it("does nothing on a tap outside the hat days", () => {
    const svg = on("2027-01-10");
    press(svg, "touch");
    expect(svg).not.toHaveClass("Avatar--hat-on");
  });

  it("doesn't stop the tap from reaching a link around it", () => {
    const svg = on("2026-12-10");
    const seen: string[] = [];
    container.addEventListener("pointerdown", () => seen.push("parent"));
    press(svg, "touch");
    expect(seen).toEqual(["parent"]);
  });
});
