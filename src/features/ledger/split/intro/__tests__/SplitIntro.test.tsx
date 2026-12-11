import { describe, it, expect, vi, beforeEach, afterEach } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";

const me = vi.hoisted(() => ({
  tutorials: {} as { splitIntro?: unknown },
  onboardingPending: false,
}));
vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({
    user: {
      id: "doc-1",
      userId: "u",
      tutorials: me.tutorials,
      onboardingPending: me.onboardingPending,
    },
  }),
}));
const updateUserFields = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/hooks/useUserQuery", () => ({ updateUserFields }));
const track = vi.hoisted(() => vi.fn());
vi.mock("@/utils/analytics", () => ({ track }));

import { HomeSplitIntro } from "../HomeSplitIntro";
import { SplitIntro } from "../SplitIntro";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const open = () => !!document.querySelector(".Slides");
const heading = () => document.querySelector(".Slides__heading")?.textContent;
const dots = () => document.querySelector(".Slides__dots")?.getAttribute("aria-label");
const click = (text: string) => {
  act(() =>
    [...document.querySelectorAll<HTMLButtonElement>("button")]
      .find((b) => b.textContent?.trim().toLowerCase() === text)!
      .click(),
  );
};

describe("HomeSplitIntro", () => {
  let root: Root;
  beforeEach(() => {
    vi.useFakeTimers();
    me.tutorials = {};
    me.onboardingPending = false;
    updateUserFields.mockClear();
    track.mockClear();
    root = createRoot(document.createElement("div"));
  });
  afterEach(() => {
    act(() => root.unmount());
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  // A new root each time: a MemoryRouter keeps its first location.
  const render = (path: string) => {
    act(() => root.unmount());
    root = createRoot(document.createElement("div"));
    act(() =>
      root.render(
        <MemoryRouter initialEntries={[path]}>
          <HomeSplitIntro />
        </MemoryRouter>,
      ),
    );
  };
  const settle = () => {
    act(() => {
      vi.advanceTimersByTime(3000);
    });
  };

  it("opens on Home once it settles, announcement first, and records it as seen", () => {
    render("/dashboard");
    expect(open()).toBe(false);
    settle();
    expect(open()).toBe(true);
    expect(heading()).toBe("introducing split costs!");
    expect(dots()).toBe("slide 1 of 7");
    expect(updateUserFields).toHaveBeenCalledWith("doc-1", {
      "tutorials.splitIntro": expect.anything(),
    });
  });

  it("stays closed for the rest of the visit once closed", () => {
    render("/dashboard");
    settle();
    click("skip");
    expect(open()).toBe(false);
    expect(track).toHaveBeenCalledWith("split_intro", { from: "home", result: "skipped" });
    settle();
    expect(open()).toBe(false);
  });

  it("never opens again once seen, nor off Home, nor during the welcome wizard", () => {
    me.tutorials = { splitIntro: { seconds: 1 } };
    render("/dashboard");
    settle();
    expect(open()).toBe(false);

    me.tutorials = {};
    render("/l/abc");
    settle();
    expect(open()).toBe(false);

    me.onboardingPending = true;
    render("/dashboard");
    settle();
    expect(open()).toBe(false);
  });

  it("on a preview build, opens even once seen and never records it", () => {
    vi.stubEnv("VITE_FIREBASE_ENV", "preview");
    me.tutorials = { splitIntro: { seconds: 1 } };
    render("/dashboard");
    settle();
    expect(open()).toBe(true);

    me.tutorials = {};
    render("/dashboard");
    settle();
    expect(open()).toBe(true);
    expect(updateUserFields).not.toHaveBeenCalled();
  });
});

describe("SplitIntro from Manage", () => {
  let root: Root;
  beforeEach(() => {
    me.tutorials = { splitIntro: { seconds: 1 } };
    updateUserFields.mockClear();
    track.mockClear();
    root = createRoot(document.createElement("div"));
  });
  afterEach(() => act(() => root.unmount()));

  it("skips the announcement, walks to the end, and doesn't write again once seen", () => {
    const onClose = vi.fn();
    act(() => root.render(<SplitIntro isOpen from="manage" onClose={onClose} />));
    expect(heading()).toBe("turn it on for a log");
    expect(dots()).toBe("slide 1 of 6");
    for (let i = 0; i < 5; i++) click("next");
    expect(heading()).toBe("what counts as spending");
    click("done");
    expect(onClose).toHaveBeenCalled();
    expect(track).toHaveBeenCalledWith("split_intro", { from: "manage", result: "finished" });
    expect(updateUserFields).not.toHaveBeenCalled();
  });
});
