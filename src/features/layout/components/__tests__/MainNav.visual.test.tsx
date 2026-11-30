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
vi.mock("react-firebase-hooks/auth", () => ({ useAuthState: () => [null, false] }));
vi.mock("@/contexts", () => ({ useCurrentUser: () => ({ user: null, isLoading: false }) }));
vi.mock("@/hooks/useGetCurrentGroups", () => ({
  useGetCurrentGroups: () => ({ allGroups: [], isSuccess: true, isLoading: false }),
}));
vi.mock("@/hooks/useGetMyLedgers", () => ({ useGetMyLedgers: () => ({ ledgers: [] }) }));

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
});
