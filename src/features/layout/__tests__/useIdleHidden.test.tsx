import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";

import { FOOTER_IDLE_MS, SETTLE_MS, useIdleHidden } from "../useIdleHidden";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const Probe = () => {
  const { hidden, holdProps } = useIdleHidden();
  return (
    <div data-hidden={hidden} {...holdProps}>
      <a href="#x">link</a>
    </div>
  );
};

describe("useIdleHidden", () => {
  let container: HTMLDivElement;
  let root: Root;
  const hidden = () => container.firstElementChild!.getAttribute("data-hidden") === "true";
  const fire = (type: string, target: EventTarget = document) =>
    act(() => {
      target.dispatchEvent(new Event(type, { bubbles: false }));
    });
  const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

  beforeEach(() => {
    vi.useFakeTimers();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root.render(<Probe />));
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
  });

  it("shows at first, then hides after the idle delay", () => {
    expect(hidden()).toBe(false);
    wait(FOOTER_IDLE_MS - 1);
    expect(hidden()).toBe(false);
    wait(1);
    expect(hidden()).toBe(true);
  });

  it("comes back on a scroll anywhere (scroll doesn't bubble), then hides again", () => {
    wait(FOOTER_IDLE_MS + SETTLE_MS);
    const scroller = document.createElement("div");
    document.body.appendChild(scroller);
    fire("scroll", scroller);
    expect(hidden()).toBe(false);
    wait(FOOTER_IDLE_MS);
    expect(hidden()).toBe(true);
    scroller.remove();
  });

  it("comes back on a wheel, swipe or key (pages too short to scroll)", () => {
    for (const type of ["wheel", "touchmove", "keydown"]) {
      wait(FOOTER_IDLE_MS);
      expect(hidden()).toBe(true);
      fire(type);
      expect(hidden()).toBe(false);
    }
  });

  it("ignores the scroll of the page settling just after it hides", () => {
    wait(FOOTER_IDLE_MS);
    fire("scroll");
    expect(hidden()).toBe(true);
    wait(SETTLE_MS);
    fire("scroll");
    expect(hidden()).toBe(false);
  });

  it("keeps activity pushing the hide back", () => {
    wait(FOOTER_IDLE_MS - 100);
    fire("wheel");
    wait(FOOTER_IDLE_MS - 100);
    expect(hidden()).toBe(false);
  });

  it("stays while focus is inside it, and hides once focus leaves", () => {
    act(() => container.querySelector("a")!.focus());
    wait(FOOTER_IDLE_MS * 2);
    expect(hidden()).toBe(false);
    act(() => container.querySelector("a")!.blur());
    wait(FOOTER_IDLE_MS);
    expect(hidden()).toBe(true);
  });
});
