import { describe, it, expect, vi, beforeEach, afterEach } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { Snackbar } from "@/components/ToastContainer";
import { MAX_TOASTS, useToast } from "@/hooks/useToast";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const toast = (variant: "error" | "success", id = "1") => ({
  id,
  message: `Saved ${id}`,
  variant,
  timestamp: new Date("2026-11-23T09:00:00Z"),
});

describe("Snackbar", () => {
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
    vi.useRealTimers();
  });

  it("closes a toast with its ×", () => {
    const onRemove = vi.fn();
    act(() => root.render(<Snackbar toasts={[toast("success")]} onRemove={onRemove} />));
    const close = container.querySelector<HTMLButtonElement>(".Snackbar__close")!;
    expect(close).toHaveAccessibleName("Close");
    act(() => close.click());
    expect(onRemove).toHaveBeenCalledWith("1");
  });

  it("doesn't close when the toast itself is pressed: it doesn't block the page", () => {
    const onRemove = vi.fn();
    act(() => root.render(<Snackbar toasts={[toast("error")]} onRemove={onRemove} />));
    act(() => container.querySelector<HTMLElement>(".Snackbar__message")!.click());
    act(() => container.querySelector<HTMLElement>(".Snackbar")!.click());
    expect(onRemove).not.toHaveBeenCalled();
  });

  it("says errors with weight and an alert, successes with a ✓ and a status", () => {
    act(() =>
      root.render(
        <Snackbar toasts={[toast("success", "a"), toast("error", "b")]} onRemove={() => {}} />,
      ),
    );
    const [ok, error] = Array.from(container.querySelectorAll(".Snackbar__item"));
    expect(ok).toHaveAttribute("role", "status");
    expect(ok.querySelector(".Snackbar__mark")).toHaveTextContent("✓");
    expect(error).toHaveAttribute("role", "alert");
    expect(error).toHaveClass("Snackbar__item--error");
    expect(error.querySelector(".Snackbar__mark img")).not.toBeNull();
  });

  it("stacks toasts, oldest first, keeping the newest few, each leaving on its own", () => {
    vi.useFakeTimers();
    let api: ReturnType<typeof useToast> | undefined;
    const Host = () => {
      api = useToast();
      return <Snackbar toasts={api.toasts} onRemove={api.removeToast} />;
    };
    act(() => root.render(<Host />));
    act(() => {
      for (let i = 1; i <= MAX_TOASTS + 1; i++) api!.showToast(`toast ${i}`, "success");
    });
    const messages = () =>
      Array.from(container.querySelectorAll(".Snackbar__message")).map((m) => m.textContent);
    expect(messages()).toEqual(["toast 2", "toast 3", "toast 4"]);
    act(() => vi.advanceTimersByTime(4000));
    expect(messages()).toEqual([]);
  });
});
