import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";

import Marquee from "@/components/Marquee";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("Marquee", () => {
  let container: HTMLDivElement;
  let root: Root;

  // jsdom has no layout: say how wide the text is and how much room it gets.
  const size = (scrollWidth: number, clientWidth: number) => {
    const el = container.querySelector<HTMLElement>(".Marquee")!;
    Object.defineProperty(el, "scrollWidth", { value: scrollWidth, configurable: true });
    Object.defineProperty(el, "clientWidth", { value: clientWidth, configurable: true });
    return el;
  };
  const render = () =>
    act(() =>
      root.render(
        <div className="Row" tabIndex={0}>
          <Marquee host=".Row">weekend trips with the whole family</Marquee>
          <button>edit</button>
        </div>,
      ),
    );
  const row = () => container.querySelector<HTMLElement>(".Row")!;
  const fire = (type: string, target = row()) =>
    act(() => {
      target.dispatchEvent(
        new MouseEvent(type, { bubbles: type !== "mouseenter" && type !== "mouseleave" }),
      );
    });

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    window.matchMedia = vi.fn(() => ({ matches: false })) as never;
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("slides by the overflow while its host is hovered, then rests", () => {
    render();
    const el = size(300, 100);
    fire("mouseenter");
    expect(el.classList.contains("Marquee--running")).toBe(true);
    expect(el.style.getPropertyValue("--marquee-shift")).toBe("-200px");
    expect(el.style.getPropertyValue("--marquee-duration")).toBe("6.20s");
    fire("mouseleave");
    expect(el.classList.contains("Marquee--running")).toBe(false);
  });

  it("stays still when the name fits", () => {
    render();
    const el = size(100, 100);
    fire("mouseenter");
    expect(el.classList.contains("Marquee--running")).toBe(false);
  });

  it("runs on keyboard focus anywhere in the host, until focus leaves it", () => {
    render();
    const el = size(300, 100);
    act(() => row().focus());
    expect(el.classList.contains("Marquee--running")).toBe(true);
    act(() => container.querySelector("button")!.focus());
    expect(el.classList.contains("Marquee--running")).toBe(true);
    act(() => (document.activeElement as HTMLElement).blur());
    expect(el.classList.contains("Marquee--running")).toBe(false);
  });

  it("under reduced motion, gives the full name as a tooltip instead", () => {
    window.matchMedia = vi.fn(() => ({ matches: true })) as never;
    render();
    const el = size(300, 100);
    fire("mouseenter");
    expect(el.classList.contains("Marquee--running")).toBe(false);
    expect(el.title).toBe("weekend trips with the whole family");
  });
});
