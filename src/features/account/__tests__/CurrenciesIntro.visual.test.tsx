import { describe, it, expect, vi } from "vite-plus/test";

// The pop-up alone; nothing here may load Firebase (CI has no config).
vi.mock("@/contexts", () => ({ useCurrentUser: () => ({ user: null }) }));
vi.mock("@/hooks/useUserQuery", () => ({ updateUserFields: async () => {} }));
vi.mock("@/hooks/useGetMyLedgers", () => ({ useGetMyLedgers: () => ({ ledgers: [] }) }));
vi.mock("@/hooks/useLedgerMonthTotals", () => ({ useLedgerMonthSummaries: () => ({}) }));
vi.mock("@/hooks/useToastContext", () => ({ useToastContext: () => ({ showToast: () => {} }) }));

import { CurrenciesIntroModal } from "../CurrenciesIntro";
import { PHONE, useVisualHarness } from "@/test/visual";

describe("CurrenciesIntro (visual)", () => {
  const v = useVisualHarness();

  it("says what's new, shows the default, and the others found in their logs", async () => {
    await v.viewport(PHONE);
    v.render(
      <CurrenciesIntroModal
        userDocId="u1"
        defaultCurrency="CAD"
        suggested={["JPY", "USD", "THB"]}
        onClose={() => {}}
      />,
    );
    await v.settled();
    const modal = document.querySelector<HTMLElement>(".CurrenciesIntro")!;
    expect(modal.querySelectorAll(".CurrencyList__row")).toHaveLength(3);
    const buttons = [...modal.querySelectorAll(".Modal__footer button")].map((b) =>
      b.textContent?.trim().toLowerCase(),
    );
    expect(buttons.slice(-2)).toEqual(["close", "save my currencies"]);
    expect(modal.querySelector('[aria-label="Close"]')).not.toBeNull();
    await v.sizes("currencies intro");
  });
});
