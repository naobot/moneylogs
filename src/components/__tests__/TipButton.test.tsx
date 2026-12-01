import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import TipButton, { LONG_PRESS_MS } from "../TipButton";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("TipButton", () => {
  let container: HTMLDivElement;
  let root: Root;
  let onClick: ReturnType<typeof vi.fn<() => void>>;

  beforeEach(() => {
    vi.useFakeTimers();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    onClick = vi.fn<() => void>();
    act(() =>
      root.render(
        <TipButton label="add a currency" tip="Adds a row for another currency" onClick={onClick}>
          +
        </TipButton>,
      ),
    );
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
  });

  const button = () => container.querySelector<HTMLButtonElement>("button")!;
  const tip = () => document.querySelector('[role="tooltip"]');
  const pointer = (type: string, pointerType: string) =>
    act(() => {
      const e = new Event(type, { bubbles: true }) as Event & { pointerType: string };
      Object.defineProperty(e, "pointerType", { value: pointerType });
      button().dispatchEvent(e);
    });

  it("is named for screen readers and does its action on a tap, with no tip", () => {
    expect(button()).toHaveAttribute("aria-label", "add a currency");
    pointer("pointerdown", "touch");
    pointer("pointerup", "touch");
    act(() => button().click());
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(tip()).toBeNull();
  });

  it("shows its tip on a press and hold, and that press doesn't do the action", () => {
    pointer("pointerdown", "touch");
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS));
    expect(tip()?.textContent).toBe("Adds a row for another currency");
    expect(button().getAttribute("aria-describedby")).toBeTruthy();
    pointer("pointerup", "touch");
    act(() => button().click());
    expect(onClick).not.toHaveBeenCalled();
    // The next tap acts again.
    pointer("pointerdown", "touch");
    pointer("pointerup", "touch");
    act(() => button().click());
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
