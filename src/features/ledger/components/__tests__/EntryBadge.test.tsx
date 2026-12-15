import { describe, it, expect, vi, beforeEach, afterEach } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";

vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({ user: { id: "doc-1", userId: "u", tutorials: {} } }),
}));
vi.mock("@/hooks/useUserQuery", () => ({ updateUserFields: vi.fn(async () => {}) }));
const track = vi.hoisted(() => vi.fn());
vi.mock("@/utils/analytics", () => ({ track }));

import { EntryBadge } from "../EntryBadge";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("EntryBadge", () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    track.mockClear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const link = () => document.querySelector<HTMLButtonElement>(".HelpTip__action");
  const heading = () => document.querySelector(".Slides__heading")?.textContent;
  const dots = () => document.querySelector(".Slides__dots")?.getAttribute("aria-label");
  const openTip = (selector: string) =>
    act(() => {
      const trigger = container.querySelector<HTMLButtonElement>(selector)!;
      trigger.focus();
      trigger.click();
    });

  it("a one-off's tip, in the form, links to the slides without the announcement", () => {
    act(() => root.render(<EntryBadge kind="oneOff" />));
    openTip(".HelpTip");
    expect(link()!.textContent).toBe("how one-offs work");
    act(() => link()!.click());
    expect(heading()).toBe("mark it when you log it");
    expect(dots()).toBe("slide 1 of 4");
    act(() =>
      [...document.querySelectorAll<HTMLButtonElement>("button")]
        .find((b) => b.textContent?.trim().toLowerCase() === "skip")!
        .click(),
    );
    expect(heading()).toBeUndefined();
    expect(track).toHaveBeenCalledWith("one_off_intro", { from: "badge", result: "skipped" });
  });

  it("the list's 1× tip has the link too", () => {
    act(() => root.render(<EntryBadge kind="oneOff" iconOnly />));
    openTip(".EntryBadge--icon");
    act(() => link()!.click());
    expect(heading()).toBe("mark it when you log it");
  });

  it("fixed and scheduled tips stay plain tooltips", () => {
    act(() => root.render(<EntryBadge kind="fixed" />));
    openTip(".HelpTip");
    expect(document.querySelector('[role="tooltip"]')).not.toBeNull();
    expect(link()).toBeNull();
  });
});
