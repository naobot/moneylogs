import { describe, it, expect, beforeEach, afterEach } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import Modal from "@/components/Modal";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("Modal.Header", () => {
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
    document.getElementById("modal-root")?.remove();
  });

  const header = () => document.querySelector(".Modal__header")!;

  it("is always the black bar, with no striped chrome", () => {
    act(() =>
      root.render(
        <Modal isOpen onClose={() => {}}>
          <Modal.Header title="Categories" />
        </Modal>,
      ),
    );
    expect(header().className.trim()).toBe("Modal__header");
    expect(header().querySelector(".tex-stripe")).toBeNull();
    expect(header().querySelector(".Modal__title")!.textContent).toBe("Categories");
  });

  it("closes from its × button (on by default), which never submits a form", () => {
    let closed = 0;
    act(() =>
      root.render(
        <Modal isOpen onClose={() => (closed += 1)}>
          <Modal.Header title="Categories" />
        </Modal>,
      ),
    );
    const close = header().querySelector<HTMLButtonElement>(".Modal__button--close")!;
    expect(close.type).toBe("button");
    expect(close.getAttribute("aria-label")).toBe("Close");
    act(() => close.click());
    expect(closed).toBe(1);
  });

  it("has no × where leaving isn't a choice, or nothing would close it", () => {
    act(() =>
      root.render(
        <Modal isOpen onClose={() => {}}>
          <Modal.Header title="Categories" showCloseButton={false} />
        </Modal>,
      ),
    );
    expect(header().querySelector(".Modal__button--close")).toBeNull();
    act(() =>
      root.render(
        <Modal isOpen>
          <Modal.Header title="Categories" />
        </Modal>,
      ),
    );
    expect(header().querySelector(".Modal__button--close")).toBeNull();
  });

  it("puts back (to a view in the same window) before the title, the × still at the end", () => {
    let backs = 0;
    act(() =>
      root.render(
        <Modal isOpen onClose={() => {}}>
          <Modal.Header
            title="categories"
            back={{ label: "categories", onClick: () => (backs += 1) }}
          />
        </Modal>,
      ),
    );
    const controls = [...header().children].map((el) => el.className);
    expect(controls).toEqual(["Modal__back", "Modal__title", "Modal__button--close"]);
    const back = header().querySelector<HTMLButtonElement>(".Modal__back")!;
    expect(back.getAttribute("aria-label")).toBe("Back to categories");
    act(() => back.click());
    expect(backs).toBe(1);
  });
});
