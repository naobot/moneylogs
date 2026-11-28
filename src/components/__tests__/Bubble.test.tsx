import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { act, ReactNode } from "react";
import { createRoot, Root } from "react-dom/client";
import Bubble, { BubbleSpeaker, NudgeBadge, NudgeMark } from "@/components/Bubble";
import { bubbleClassName } from "@/components/bubbleClassName";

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

describe("Bubble", () => {
  it("has a tail aimed up at its speaker unless told otherwise", () => {
    render(<Bubble>hi</Bubble>);
    expect(container.firstElementChild).toHaveClass("Bubble", "Bubble--up");
    expect(container.firstElementChild).not.toHaveClass("Bubble--inverse");
  });

  it("can point left, and invert", () => {
    render(
      <Bubble tail="left" inverse className="keep-case">
        hi
      </Bubble>,
    );
    expect(container.firstElementChild).toHaveClass("Bubble--left", "Bubble--inverse", "keep-case");
  });

  it("gives a floating panel the same classes", () => {
    expect(bubbleClassName({ inverse: true }, "BuddyBubble")).toBe(
      "Bubble Bubble--up Bubble--inverse BuddyBubble",
    );
  });

  it("puts a face beside a left-tailed bubble, hidden from screen readers", () => {
    render(<BubbleSpeaker face="ฅ^•ω•^ฅ">Ooh, an acorn!</BubbleSpeaker>);
    expect(container.querySelector(".Bubble__face")).toHaveAttribute("aria-hidden", "true");
    expect(container.querySelector(".Bubble")).toHaveClass("Bubble--left");
    expect(container.querySelector(".Bubble")).toHaveTextContent("Ooh, an acorn!");
  });
});

describe("NudgeBadge", () => {
  it("is a button named in words, saying whether its bubble is open", () => {
    const onClick = vi.fn();
    render(<NudgeBadge aria-label="mika sent you something" onClick={onClick} />);
    const badge = container.querySelector("button")!;
    expect(badge).toHaveAccessibleName("mika sent you something");
    expect(badge).toHaveAttribute("aria-expanded", "false");
    act(() => badge.click());
    expect(onClick).toHaveBeenCalledOnce();
    render(<NudgeBadge aria-label="mika sent you something" onClick={onClick} expanded />);
    expect(container.querySelector("button")).toHaveAttribute("aria-expanded", "true");
  });

  it("has a decorative twin for inside another control", () => {
    render(<NudgeMark />);
    expect(container.querySelector("button")).toBeNull();
    expect(container.querySelector(".NudgeBadge")).toHaveAttribute("aria-hidden", "true");
  });
});
