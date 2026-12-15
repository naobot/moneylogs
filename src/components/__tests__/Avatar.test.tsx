import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import Avatar from "../Avatar";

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
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(`${date}T12:00:00`));
    act(() => root.render(<Avatar avatar={avatar} name={name} size={size} />));
    return container.querySelector("svg, span")!;
  };

  it("brings a hat (shown on hover) from 1 to 21 December", () => {
    for (const date of ["2026-12-01", "2026-12-21"]) {
      const svg = on(date);
      expect(svg).toHaveClass("Avatar--hat");
      expect(svg.querySelectorAll(".Avatar__hat")).toHaveLength(2);
      // The avatar is masked by the hat's cover, by an id the mask really has.
      const id = svg.querySelector("mask")!.id;
      expect(id).toMatch(/^[\w-]+$/);
      expect(svg.querySelector(`path[mask="url(#${id})"]`)).not.toBeNull();
    }
  });

  it("has no hat the rest of the year", () => {
    for (const date of ["2026-11-30", "2026-12-22", "2027-06-01"]) {
      const svg = on(date);
      expect(svg).not.toHaveClass("Avatar--hat");
      expect(svg.querySelector("mask, .Avatar__hat")).toBeNull();
    }
  });

  it("puts it on pixel initials too, but not the mini avatar or a text initial", () => {
    expect(on("2026-12-10", 30, null)).toHaveClass("Avatar--hat");
    expect(on("2026-12-10", 15).querySelector(".Avatar__hat")).toBeNull();
    // No pixel glyph for it: the initial is plain text in a box.
    expect(on("2026-12-10", 30, null, "さくら")).not.toHaveClass("Avatar--hat");
  });
});
