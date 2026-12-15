import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { HelpTip } from "../HelpTip";
import { HOVER_OPEN_DELAY } from "@/hooks/useHoverIntent";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("HelpTip", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root.render(<HelpTip label="What is this?">it explains things</HelpTip>));
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
  });

  const button = () => container.querySelector<HTMLButtonElement>(".HelpTip")!;
  const tip = () => document.querySelector('[role="tooltip"]');

  it("labels the button and starts closed", () => {
    expect(button().getAttribute("aria-label")).toBe("What is this?");
    expect(tip()).toBeNull();
  });

  it("opens on focus and describes the button, closes on Escape", () => {
    act(() => button().focus());
    expect(tip()!.textContent).toBe("it explains things");
    expect(button().getAttribute("aria-describedby")).toBe(tip()!.querySelector("p")!.id);
    act(() => {
      button().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(tip()).toBeNull();
  });

  it("opens after a beat of mouse hover and closes on leave", () => {
    act(() => {
      button().dispatchEvent(
        new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }),
      );
    });
    expect(tip()).toBeNull();
    act(() => {
      vi.advanceTimersByTime(HOVER_OPEN_DELAY);
    });
    expect(tip()).not.toBeNull();
    act(() => {
      button().dispatchEvent(
        new PointerEvent("pointerout", { bubbles: true, pointerType: "mouse" }),
      );
    });
    expect(tip()).toBeNull();
  });

  it("stays open on a tap, and closes when tapping away", () => {
    act(() => {
      button().focus();
      button().click();
    });
    expect(tip()).not.toBeNull();
    act(() => button().blur());
    expect(tip()).toBeNull();
  });
});

describe("HelpTip with an action", () => {
  let container: HTMLDivElement;
  let root: Root;
  const onAction = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    onAction.mockClear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() =>
      root.render(
        <HelpTip label="What is this?" action={{ text: "how it works", onClick: onAction }}>
          it explains things
        </HelpTip>,
      ),
    );
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
  });

  const button = () => container.querySelector<HTMLButtonElement>(".HelpTip")!;
  const panel = () => document.querySelector('[role="dialog"]');
  const link = () => document.querySelector<HTMLButtonElement>(".HelpTip__action")!;
  const mouse = (el: Element, type: "pointerover" | "pointerout") =>
    act(() => {
      el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: "mouse" }));
    });

  it("opens on a tap with the link after the note; the link closes it and acts", () => {
    act(() => {
      button().focus();
      button().click();
    });
    expect(panel()!.textContent).toBe("it explains thingshow it works");
    act(() => link().click());
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(panel()).toBeNull();
  });

  it("keeps focus on the ? when the panel is pressed, so the tip doesn't blur shut", () => {
    act(() => button().focus());
    const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    act(() => {
      link().dispatchEvent(press);
    });
    expect(press.defaultPrevented).toBe(true);
    expect(panel()).not.toBeNull();
  });

  it("lingers when the mouse leaves for the panel, and closes once it leaves both", () => {
    mouse(button(), "pointerover");
    act(() => {
      vi.advanceTimersByTime(HOVER_OPEN_DELAY);
    });
    mouse(button(), "pointerout");
    mouse(panel()!, "pointerover");
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(panel()).not.toBeNull();
    mouse(panel()!, "pointerout");
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(panel()).toBeNull();
  });

  it("Tab from the ? moves to the link, and tabbing on closes it", () => {
    act(() => button().focus());
    act(() => {
      button().dispatchEvent(
        new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }),
      );
    });
    expect(document.activeElement).toBe(link());
    expect(panel()).not.toBeNull();
    act(() => link().blur());
    expect(panel()).toBeNull();
  });
});
