import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { act, ReactNode } from "react";
import { createRoot, Root } from "react-dom/client";
import { getByRole } from "@testing-library/dom";
import FreshNotice, { FreshCard } from "@/components/FreshNotice";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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
});

const render = (ui: ReactNode) => act(() => root.render(ui));

describe("FreshNotice", () => {
  it("is a button named by its line alone (the mark and › are decoration)", () => {
    const onClick = vi.fn();
    render(
      <FreshNotice onClick={onClick}>your budget buddy has something to show you</FreshNotice>,
    );
    const row = getByRole(container, "button", {
      name: "your budget buddy has something to show you",
    });
    act(() => row.click());
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("holds a card's line and answers in a named section", () => {
    render(
      <FreshCard title="november in review" aria-label="Month review">
        <p>want to change the budgets for december?</p>
        <button type="button">adjust budgets</button>
      </FreshCard>,
    );
    const card = getByRole(container, "region", { name: "Month review" });
    expect(card).toHaveClass("FreshNotice", "FreshNotice--card");
    expect(card.querySelector(".FreshNotice__title")).toHaveTextContent("november in review");
  });
});
