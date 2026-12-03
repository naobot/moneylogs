import { describe, it, expect, vi } from "vite-plus/test";
import { MemoryRouter, Route, Routes } from "react-router-dom";

// S11: the logged-out landing page, plain and from an invite link.
vi.mock("@/config/firebase-config", () => ({
  auth: { currentUser: null },
  db: {},
  storage: {},
  functions: {},
  analytics: null,
}));
vi.mock("react-firebase-hooks/auth", () => ({ useAuthState: () => [null, false] }));
vi.mock("@/hooks/useGetMyLedgers", () => ({ useGetMyLedgers: () => ({ ledgers: [] }) }));
vi.mock("@/hooks/useRegisterNewUser", () => ({
  useRegisterNewUser: () => ({
    addNewUser: { mutate: async () => {} },
    addNewUserFn: async () => {},
  }),
}));

import { Landing } from "../Landing";
import { PHONE, useVisualHarness } from "@/test/visual";

const TABLET = { width: 820, height: 1180 };
const WIDE = { width: 1440, height: 900 };

describe("landing (visual)", () => {
  const v = useVisualHarness();

  // As Layout lays out a "roomy" page. `full` lets the page run its whole length, so one
  // shot shows the full scroll; otherwise it's a screen tall and scrolls inside.
  const screen = (path: string, element: React.ReactNode, height?: number) => (
    <div
      className="Content"
      data-text="roomy"
      style={height ? { height } : { height: "auto", overflow: "visible" }}
    >
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/" element={element} />
          <Route path="/g/:groupId/invite" element={element} />
        </Routes>
      </MemoryRouter>
    </div>
  );

  it("phone: the whole page, examples cut to a few items", async () => {
    await v.viewport(PHONE);
    v.render(screen("/", <Landing />));
    await v.settled();
    expect(v.container.querySelectorAll(".Landing__window")).toHaveLength(3);
    expect(v.container.querySelectorAll(".Landing__points li")).toHaveLength(8);
    expect(v.container.querySelector(".Landing__invite")).toBeNull();
    await v.sizes("landing");
  });

  it("phone: from an invite link, the pinned bar and no guest option", async () => {
    await v.viewport(PHONE);
    v.render(screen("/g/trip1/invite", <Landing invite="log" />, PHONE.height));
    await v.settled();
    const bar = v.container.querySelector(".Landing__invite")!;
    expect(bar.getBoundingClientRect().bottom).toBe(PHONE.height);
    expect(v.container.textContent).not.toContain("Try without an account");
    await v.sizes("landing invite");
  });

  it("tablet: one column across the full width", async () => {
    await v.viewport(TABLET);
    v.render(screen("/", <Landing />));
    await v.settled();
    const hero = v.container.querySelector(".Landing__hero")!.getBoundingClientRect();
    const actions = v.container.querySelector(".Landing__actions")!.getBoundingClientRect();
    expect(actions.width).toBe(hero.width);
    expect(actions.top).toBeGreaterThan(
      v.container.querySelector(".Landing__pitch--more")!.getBoundingClientRect().bottom,
    );
    await v.snapshot("landing tablet");
  });

  it("wide: the main width, with the actions in a second column beside the pitch", async () => {
    await v.viewport(WIDE);
    v.render(screen("/", <Landing />));
    await v.settled();
    const hero = v.container.querySelector(".Landing__hero")!.getBoundingClientRect();
    const pitch = v.container.querySelector(".Landing__pitch")!.getBoundingClientRect();
    const actions = v.container.querySelector(".Landing__actions")!.getBoundingClientRect();
    expect(hero.width).toBe(800);
    expect(actions.left).toBeGreaterThan(pitch.right);
    expect(actions.right).toBe(hero.right);
    await v.snapshot("landing wide");
  });
});
