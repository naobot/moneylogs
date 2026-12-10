import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import PickerText from "../PickerText";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("PickerText", () => {
  let container: HTMLDivElement;
  let root: Root;
  let onChange: ReturnType<typeof vi.fn<(value: string) => void>>;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    onChange = vi.fn<(value: string) => void>();
    act(() =>
      root.render(
        <PickerText type="date" aria-label="date" value="2026-11-30" onChange={onChange} />,
      ),
    );
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const native = () => container.querySelector<HTMLInputElement>('input[type="date"]')!;
  it("is a named native date input drawn as text, so the OS picker opens on a tap", () => {
    expect(native()).toHaveAttribute("aria-label", "date");
    expect(native().value).toBe("2026-11-30");
    expect(container.querySelector(".PickerText__text")!.textContent).toMatch(/30/);
  });

  it("draws a time as text in the display format, and passes a picked one on", () => {
    act(() =>
      root.render(<PickerText type="time" aria-label="time" value="14:05" onChange={onChange} />),
    );
    const time = container.querySelector<HTMLInputElement>('input[type="time"]')!;
    expect(container.querySelector(".PickerText__text")!.textContent).toMatch(/05/);
    const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!;
    act(() => {
      descriptor.set?.call(time, "09:30");
      time.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(onChange).toHaveBeenLastCalledWith("09:30");
  });

  it("opens the picker from anywhere on the date where the browser can", () => {
    const showPicker = vi.fn();
    native().showPicker = showPicker;
    act(() => native().click());
    expect(showPicker).toHaveBeenCalledTimes(1);
  });

  it("leaves a tap to the phone, which opens its own picker (no second one)", () => {
    const showPicker = vi.fn();
    native().showPicker = showPicker;
    const press = (pointerType: string) =>
      act(() => {
        const down = new MouseEvent("pointerdown", { bubbles: true });
        Object.defineProperty(down, "pointerType", { value: pointerType });
        native().dispatchEvent(down);
        native().click();
      });
    press("touch");
    expect(showPicker).not.toHaveBeenCalled();
    press("mouse");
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

  it("never passes on a day before its earliest (split from)", () => {
    act(() =>
      root.render(
        <PickerText
          type="date"
          aria-label="date"
          value="2026-11-01"
          min="2026-11-01"
          onChange={onChange}
        />,
      ),
    );
    expect(native().min).toBe("2026-11-01");
    act(() => {
      native().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    });
    expect(onChange).toHaveBeenLastCalledWith("2026-11-01");
    const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!;
    act(() => {
      descriptor.set?.call(native(), "2025-03-04");
      native().dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(onChange).toHaveBeenLastCalledWith("2026-11-01");
  });
});
