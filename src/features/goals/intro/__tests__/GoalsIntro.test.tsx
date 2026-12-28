import { describe, it, expect, vi, beforeEach, afterEach } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

const me = vi.hoisted(() => ({
  tutorials: {} as { goalsIntro?: unknown },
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

import { HomeGoalsIntro } from "../HomeGoalsIntro";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Where the router is, to see "Set a goal" go to the wizard.
const Where = () => (
  <span data-testid="where">{useLocation().pathname + useLocation().search}</span>
);
const where = () => document.querySelector("[data-testid=where]")?.textContent;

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

describe("HomeGoalsIntro", () => {
  let root: Root;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2027, 0, 10, 12));
    me.tutorials = {};
    me.onboardingPending = false;
    updateUserFields.mockClear();
    track.mockClear();
    root = createRoot(document.body.appendChild(document.createElement("div")));
  });
  afterEach(() => {
    act(() => root.unmount());
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  // A new root each time: a MemoryRouter keeps its first location.
  const render = (path: string) => {
    act(() => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement("div")));
    act(() =>
      root.render(
        <MemoryRouter initialEntries={[path]}>
          <HomeGoalsIntro />
          <Routes>
            <Route path="*" element={<Where />} />
          </Routes>
        </MemoryRouter>,
      ),
    );
  };
  const settle = () => {
    act(() => {
      vi.advanceTimersByTime(4000);
    });
  };

  it("opens on Home once it settles, announcement first, and records it as seen", () => {
    render("/dashboard");
    expect(open()).toBe(false);
    settle();
    expect(open()).toBe(true);
    expect(heading()).toBe("new year, new goals!");
    expect(dots()).toBe("slide 1 of 5");
    expect(updateUserFields).toHaveBeenCalledWith("doc-1", {
      "tutorials.goalsIntro": expect.anything(),
    });
  });

  it("from February 2027, the plain announcement", () => {
    vi.setSystemTime(new Date(2027, 1, 1, 9));
    render("/dashboard");
    settle();
    expect(heading()).toBe("introducing goals!");
    expect(document.body.textContent).not.toMatch(/new year|january/i);
  });

  it("walks to the end and closes as finished", () => {
    render("/dashboard");
    settle();
    for (let i = 0; i < 4; i++) click("next");
    expect(heading()).toBe("your call");
    click("set a goal");
    expect(open()).toBe(false);
    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith("goals_intro", { from: "home", result: "finished" });
    expect(where()).toBe("/goals?new");
  });

  it("later, on the last slide, closes without opening the wizard", () => {
    render("/dashboard");
    settle();
    for (let i = 0; i < 4; i++) click("next");
    click("later");
    expect(open()).toBe(false);
    expect(track).toHaveBeenCalledWith("goals_intro", { from: "home", result: "finished" });
    expect(where()).toBe("/dashboard");
  });

  it("stays closed for the rest of the visit once skipped", () => {
    render("/dashboard");
    settle();
    click("skip");
    expect(open()).toBe(false);
    expect(track).toHaveBeenCalledWith("goals_intro", { from: "home", result: "skipped" });
    settle();
    expect(open()).toBe(false);
  });

  it("never opens again once seen, nor off Home, nor during the welcome wizard", () => {
    me.tutorials = { goalsIntro: { seconds: 1 } };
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
    me.tutorials = { goalsIntro: { seconds: 1 } };
    render("/dashboard");
    settle();
    expect(open()).toBe(true);
    expect(updateUserFields).not.toHaveBeenCalled();
  });
});
