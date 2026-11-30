import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import DateStepper from "../DateStepper";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("DateStepper", () => {
  let container: HTMLDivElement;
  let root: Root;
  let onChange: ReturnType<typeof vi.fn<(value: string) => void>>;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    onChange = vi.fn<(value: string) => void>();
    act(() => root.render(<DateStepper label="date" value="2026-11-30" onChange={onChange} />));
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const native = () => container.querySelector<HTMLInputElement>('input[type="date"]')!;
  const button = (label: string) =>
    container.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;

  it("steps a day either way, across a month's end", () => {
    act(() => button("Next day").click());
    expect(onChange).toHaveBeenLastCalledWith("2026-12-01");
    act(() => button("Previous day").click());
    expect(onChange).toHaveBeenLastCalledWith("2026-11-29");
  });

  it("is a labelled native date input, so the OS picker and typing both work", () => {
    expect(native().labels?.[0]?.textContent).toBe("date");
    expect(native().value).toBe("2026-11-30");
  });

  it("opens the picker from anywhere on the date where the browser can", () => {
    const showPicker = vi.fn();
    native().showPicker = showPicker;
    act(() => native().click());
    expect(showPicker).toHaveBeenCalledTimes(1);
  });

  it("still works where showPicker is missing (iOS 15) or refuses", () => {
    // iOS 15: no showPicker at all; tapping the input opens the wheel by itself.
    Object.defineProperty(native(), "showPicker", { value: undefined, configurable: true });
    expect(() => act(() => native().click())).not.toThrow();
    // A browser that refuses (already open, not allowed here): no error escapes.
    Object.defineProperty(native(), "showPicker", {
      value: () => {
        throw new DOMException("not allowed", "NotAllowedError");
      },
      configurable: true,
    });
    expect(() => act(() => native().click())).not.toThrow();
  });

  it("keeps the last whole date when the input reports an empty one mid-edit", () => {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!;
    const set = (value: string) => descriptor.set?.call(native(), value);
    act(() => {
      set("");
      native().dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(onChange).not.toHaveBeenCalled();
    act(() => {
      set("2026-12-24");
      native().dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(onChange).toHaveBeenLastCalledWith("2026-12-24");
  });

  it("steps a day with ↑ and ↓, since the date's parts aren't visible to edit", () => {
    const press = (key: string) =>
      act(() => {
        native().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
      });
    press("ArrowUp");
    expect(onChange).toHaveBeenLastCalledWith("2026-12-01");
    press("ArrowDown");
    expect(onChange).toHaveBeenLastCalledWith("2026-11-29");
  });
});
