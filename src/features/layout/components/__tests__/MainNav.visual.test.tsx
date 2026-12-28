import { describe, it, expect, vi } from "vite-plus/test";
import { MemoryRouter } from "react-router-dom";
import { initDisplayPrefs } from "@/utils/displayPrefs";
import { initTheme } from "@/utils/theme";
import { useVisualHarness } from "@/test/visual";

vi.mock("@/config/firebase-config", () => ({
  auth: {},
  db: {},
  storage: {},
  functions: {},
  analytics: null,
}));
// Signed out unless a scene signs in (the logs row only shows signed in).
const state = vi.hoisted(() => ({ signedIn: false, goals: [] as { id: string }[] }));
vi.mock("react-firebase-hooks/auth", () => ({
  useAuthState: () => [state.signedIn ? { uid: "uid-me" } : null, false],
}));
vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({
    user: state.signedIn ? { id: "me", userId: "uid-me" } : null,
    isLoading: false,
    isUserDocSaved: state.signedIn,
  }),
}));
vi.mock("@/hooks/useNotifications", () => ({
  useLatestNotifications: () => ({ items: [], unreadCount: 0, isLoading: false, isError: false }),
  markNotificationRead: async () => {},
}));
vi.mock("@/hooks/useGoals", () => ({
  useGoals: () => ({ open: state.goals, past: [], goals: state.goals, isLoading: false }),
}));
vi.mock("@/hooks/useGetCurrentGroups", () => ({
  useGetCurrentGroups: () => ({ allGroups: [], isSuccess: true, isLoading: false }),
}));
vi.mock("@/hooks/useGetMyLedgers", () => ({
  useGetMyLedgers: () => ({
    ledgers: state.signedIn
      ? [{ id: "l1", title: "personal", memberUids: ["uid-me"], categories: [] }]
      : [],
  }),
}));

import MainNav from "../MainNav";
import "@/App.scss";

const WIDE = { width: 1440, height: 200 };

// Wide screens: the theme toggle sits right beside the wordmark, with no rule between.
describe("MainNav (visual)", () => {
  const v = useVisualHarness();

  it("wide: theme toggle beside the wordmark, no rule", async () => {
    initTheme();
    initDisplayPrefs();
    await v.viewport(WIDE);
    v.render(
      <MemoryRouter initialEntries={["/about"]}>
        <MainNav />
      </MemoryRouter>,
    );
    await v.settled();
    const wordmark = v.container.querySelector<HTMLElement>(".MainNav__wordmark")!;
    expect(getComputedStyle(wordmark).borderLeftStyle).toBe("none");
    const icon = v.container.querySelector(".MainNav__theme img, .MainNav__theme svg")!;
    const text = document.createRange();
    text.selectNodeContents(wordmark.firstChild!);
    const gap = text.getBoundingClientRect().left - icon.getBoundingClientRect().right;
    expect(gap).toBeGreaterThan(4);
    expect(gap).toBeLessThan(12);
    await v.snapshot("nav brand wide");
  });

  it("signed in: goals listed after the logs, with its flag, lit on /goals", async () => {
    state.signedIn = true;
    state.goals = [{ id: "g1" }, { id: "g2" }];
    initTheme();
    initDisplayPrefs();
    await v.viewport(WIDE);
    v.render(
      <MemoryRouter initialEntries={["/goals"]}>
        <MainNav />
      </MemoryRouter>,
    );
    await v.settled();
    const logs = [...v.container.querySelectorAll<HTMLElement>(".MainNav__logs .MainNav__log")];
    expect(logs.map((b) => b.textContent?.trim())).toEqual(["personal", "goals"]);
    const goals = logs[1];
    expect(goals.getAttribute("href")).toBe("/goals");
    expect(goals.querySelector("img")?.getAttribute("src")).toBe("/icons/moneylogs-goal.svg");
    expect(goals.className).toContain("Button--active");
    await v.snapshot("nav signed in · goals");
    await v.viewport({ width: 390, height: 200 });
    await v.snapshot("nav signed in · goals · phone");
    state.signedIn = false;
    state.goals = [];
  });
});
