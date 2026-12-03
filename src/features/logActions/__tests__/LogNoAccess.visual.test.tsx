import { describe, it, expect, vi } from "vite-plus/test";
import { MemoryRouter } from "react-router-dom";

// What someone outside a private log sees instead of it (utils/logVisibility).
const authState = vi.hoisted(() => ({
  user: null as null | { uid: string; isAnonymous: boolean },
}));
vi.mock("@/config/firebase-config", () => ({ auth: {}, db: {}, functions: {}, analytics: null }));
vi.mock("react-firebase-hooks/auth", () => ({ useAuthState: () => [authState.user, false] }));
vi.mock("@/features/startPage/StartPage", () => ({ useForgetLastPage: () => {} }));

import { LogNoAccess } from "../LogNoAccess";
import { useVisualHarness } from "@/test/visual";

const screen = () => (
  <div className="Content" data-text="roomy">
    <MemoryRouter initialEntries={["/g/g1"]}>
      <LogNoAccess />
    </MemoryRouter>
  </div>
);

describe("LogNoAccess (visual)", () => {
  const v = useVisualHarness();

  it("signed out: offers sign-in", async () => {
    authState.user = null;
    v.render(screen());
    await v.settled();
    expect(document.querySelector(".LogNoAccess h3")?.textContent).toBe("This log is private");
    expect(document.querySelector(".LogNoAccess .Button")?.textContent).toContain("Sign in");
    await v.sizes("log no access signed out");
  });

  it("an account outside a members-only log: ask a member", async () => {
    authState.user = { uid: "u1", isAnonymous: false };
    v.render(screen());
    await v.settled();
    expect(document.querySelector(".LogNoAccess")?.textContent).toContain(
      "Only its members can see it.",
    );
    expect(document.querySelector(".LogNoAccess .Button")).toBeNull();
    await v.snapshot("log no access members only");
  });

  it("a guest: save your account", async () => {
    authState.user = { uid: "g1", isAnonymous: true };
    v.render(screen());
    await v.settled();
    expect(document.querySelector(".LogNoAccess")?.textContent).toContain("Save your account");
  });
});
