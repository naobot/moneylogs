import { describe, it, expect, vi, beforeEach, afterEach } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";

const me = vi.hoisted(() => ({
  tutorials: {} as { oneOffIntro?: unknown },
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

import { HomeOneOffIntro } from "../HomeOneOffIntro";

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

describe("HomeOneOffIntro", () => {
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
          <HomeOneOffIntro />
        </MemoryRouter>,
      ),
    );
  };
  const settle = () => {
    act(() => {
      vi.advanceTimersByTime(3500);
    });
  };

  it("opens on Home once it settles, announcement first, and records it as seen", () => {
    render("/dashboard");
    expect(open()).toBe(false);
    settle();
    expect(open()).toBe(true);
    expect(heading()).toBe("introducing one-offs!");
    expect(dots()).toBe("slide 1 of 5");
    expect(updateUserFields).toHaveBeenCalledWith("doc-1", {
      "tutorials.oneOffIntro": expect.anything(),
    });
  });

  it("walks to the end and closes as finished", () => {
    render("/dashboard");
    settle();
    for (let i = 0; i < 4; i++) click("next");
    expect(heading()).toBe("use it wisely");
    click("done");
    expect(open()).toBe(false);
    expect(track).toHaveBeenCalledWith("one_off_intro", { from: "home", result: "finished" });
  });

  it("stays closed for the rest of the visit once skipped", () => {
    render("/dashboard");
    settle();
    click("skip");
    expect(open()).toBe(false);
    expect(track).toHaveBeenCalledWith("one_off_intro", { from: "home", result: "skipped" });
    settle();
    expect(open()).toBe(false);
  });

  it("never opens again once seen, nor off Home, nor during the welcome wizard", () => {
    me.tutorials = { oneOffIntro: { seconds: 1 } };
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
    me.tutorials = { oneOffIntro: { seconds: 1 } };
    render("/dashboard");
    settle();
    expect(open()).toBe(true);
    expect(updateUserFields).not.toHaveBeenCalled();
  });
});
