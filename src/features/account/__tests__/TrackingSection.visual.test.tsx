import { describe, it, expect, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser/context";

import type { Ledger } from "@/types/ledger";

vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({
    user: {
      id: "doc-1",
      userId: "uid-1",
      logTracking: { work: false },
      archivedLogs: { old: null },
    },
  }),
}));
vi.mock("@/hooks/useUserQuery", () => ({
  useUserQuery: () => ({ setLogTracked: { mutate: async () => {}, isLoading: false } }),
}));
vi.mock("@/hooks/useToastContext", () => ({ useToastContext: () => ({ showToast: () => {} }) }));

import { TrackingSection } from "../TrackingSection";
import { useVisualHarness } from "@/test/visual";
import "@/pages/me/me.scss";

const ledger = (id: string, title: string) => ({ id, title }) as Ledger;

// /me#tracking: what tracked means, then a switch per financial log, archived ones after.
describe("TrackingSection (visual)", () => {
  const v = useVisualHarness();

  it("phone: one switch per log, untracked ones off", async () => {
    await page.viewport(390, 844);
    v.render(
      <TrackingSection
        ledgers={[ledger("me", "My spending"), ledger("work", "Work card")]}
        archivedLedgers={[ledger("old", "Paris 2025")]}
      />,
    );
    await v.settled();
    const switches = [...v.container.querySelectorAll("[role=switch]")];
    // Paris 2025 is archived, so untracked by default.
    expect(switches.map((s) => s.getAttribute("aria-checked"))).toEqual(["true", "false", "false"]);
    expect(v.container.textContent).toContain(
      "Archived logs are untracked unless you turn them on.",
    );
    expect(v.container.textContent).toContain("Only financial logs have this setting.");
    await v.sizes("tracking section");
  });
});
