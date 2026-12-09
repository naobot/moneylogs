import { describe, it, expect, vi } from "vite-plus/test";
import { act } from "react";
import { page } from "vite-plus/test/browser/context";
import { MemoryRouter } from "react-router-dom";

import type { Ledger } from "@/types/ledger";

vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({
    user: { id: "doc-1", userId: "uid-1", timezone: "UTC", untrackedLogs: { work: null } },
  }),
}));
vi.mock("@/hooks/useLedgerMonthTotals", () => ({
  useLedgerMonthTotals: () => ({ me: { JPY: 42790 }, work: { JPY: 18000 } }),
}));
vi.mock("@/hooks/useUserQuery", () => ({
  useUserQuery: () => ({ setLogTracked: { mutate: async () => {}, isLoading: false } }),
}));
vi.mock("@/hooks/useToastContext", () => ({ useToastContext: () => ({ showToast: () => {} }) }));

import { LedgerList } from "../LedgerList";
import { useVisualHarness } from "@/test/visual";
import "@/features/logActions/LogActions.scss";
import "@/pages/me/me.scss";

const ledger = (id: string, title: string, members = 1) =>
  ({ id, title, memberUids: Array.from({ length: members }, (_, i) => `u${i}`) }) as Ledger;

// /me "my logs": each financial row with this month's total, its tracked / untracked
// switch, and manage.
describe("LedgerList (visual)", () => {
  const v = useVisualHarness();

  it("phone: one tracked column under one header, a ? that explains it", async () => {
    await page.viewport(390, 844);
    v.render(
      <MemoryRouter>
        <LedgerList
          ledgers={[ledger("me", "My spending"), ledger("work", "Work card", 3)]}
          onManage={() => {}}
          showTracked
        />
      </MemoryRouter>,
    );
    await v.settled();
    const switches = [...v.container.querySelectorAll(".LedgerList [role=switch]")];
    expect(switches.map((s) => s.getAttribute("aria-checked"))).toEqual(["true", "false"]);
    // "tracked" is written once, in the header; each switch still names its log.
    const visibleTracked = [...v.container.querySelectorAll(".LedgerList *")].filter(
      (el) => el.childNodes[0]?.nodeValue?.trim() === "tracked" && el.checkVisibility(),
    );
    expect(visibleTracked).toHaveLength(1);
    expect(v.container.querySelectorAll(".LedgerList .HelpTip")).toHaveLength(1);
    expect(switches[1].getAttribute("aria-labelledby")).toBeTruthy();
    const name = document.getElementById(switches[1].getAttribute("aria-labelledby")!)!;
    expect(name.textContent).toBe("Work card tracked");
    // Every switch sits under the header.
    const head = v.container.querySelector(".LedgerList__headName")!.getBoundingClientRect();
    for (const s of switches) {
      const r = s.getBoundingClientRect();
      expect(Math.abs(r.left + r.width / 2 - (head.left + head.width / 2))).toBeLessThan(1);
    }
    await v.sizes("my logs financial rows");
  });

  it("phone: the ? opens what tracked means", async () => {
    await page.viewport(390, 844);
    v.render(
      // Room under the list for the tip to show in the shot.
      <div style={{ minHeight: 260 }}>
        <MemoryRouter>
          <LedgerList ledgers={[ledger("me", "My spending")]} onManage={() => {}} showTracked />
        </MemoryRouter>
      </div>,
    );
    await v.settled();
    act(() => v.container.querySelector<HTMLButtonElement>(".LedgerList .HelpTip")!.click());
    await v.settled();
    expect(document.querySelector("[role=tooltip]")?.textContent).toContain(
      "count toward your algorithm",
    );
    await v.sizes("my logs tracked help");
  });
});
