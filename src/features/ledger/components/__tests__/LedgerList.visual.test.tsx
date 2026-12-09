import { describe, it, expect, vi } from "vite-plus/test";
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

  it("phone: rows with the tracked switch beside manage", async () => {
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
    await v.sizes("my logs financial rows");
  });
});
