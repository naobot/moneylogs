import { describe, it, expect, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser/context";
import { useVisualHarness } from "@/test/visual";
import "@/pages/me/me.scss";

vi.mock("@/config/firebase-config", () => ({ auth: {} }));
vi.mock("react-firebase-hooks/auth", () => ({
  useAuthState: () => [{ email: "nao@example.com", emailVerified: true }],
}));
vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({
    user: { id: "doc1", userId: "a1", emailPrefs: { comment: true }, notificationPrefs: {} },
  }),
}));
vi.mock("@/hooks/useToastContext", () => ({ useToastContext: () => ({ showToast: () => {} }) }));
vi.mock("@/hooks/useUserQuery", () => ({ updateUserFields: async () => {} }));
vi.mock("@/features/push/devicePush", () => ({ pushAvailable: () => false }));

import { NotificationsSection } from "../NotificationsSection";

// /me Notifications (S6): the digest as a switch, each type a row ending on an inline select.
describe("NotificationsSection (visual)", () => {
  const v = useVisualHarness();

  it("renders the digest switch and the type rows on a phone", async () => {
    await page.viewport(390, 844);
    v.render(
      <div className="SettingsLayout__body">
        <NotificationsSection />
      </div>,
    );
    await v.settled();
    const c = v.container;
    expect(c.querySelector('[role="switch"]')?.getAttribute("aria-checked")).toBe("true");
    const row = c.querySelector<HTMLElement>(".NotificationsSection__row")!;
    expect(row.getBoundingClientRect().height).toBeGreaterThanOrEqual(48);
    expect(c.querySelectorAll(".InlineSelect").length).toBeGreaterThan(5);
    await v.sizes("notifications settings");
  });
});
