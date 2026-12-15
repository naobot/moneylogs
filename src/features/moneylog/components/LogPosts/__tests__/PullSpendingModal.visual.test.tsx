import { describe, expect, it, vi } from "vite-plus/test";
import type { Ledger } from "@/types/ledger";
import type { PullGroup } from "@/utils/pullLines";

// A trip log that splits costs: a dinner you paid and one Sam paid, each split in two,
// so both show your share; and a snack that was just yours.
const GROUPS: PullGroup[] = [
  {
    ledgerId: "trip",
    title: "kyoto trip",
    entries: [
      { id: "k1", amount: 1500, of: 3000, currency: "JPY", note: "dinner", categoryName: "food" },
      { id: "k2", amount: 2200, of: 4400, currency: "JPY", note: "ryokan", categoryName: "stay" },
      { id: "k3", amount: 380, currency: "JPY", note: "snack", categoryName: "food" },
    ],
  },
];
vi.mock("@/hooks/useMyEntriesOnDay", () => ({
  useMyEntriesOnDay: () => ({
    groups: GROUPS,
    pulled: new Set<string>(),
    isLoading: false,
    isError: false,
  }),
}));

import PullSpendingModal from "../PullSpendingModal";
import { useVisualHarness } from "@/test/visual";

describe("PullSpendingModal", () => {
  const v = useVisualHarness();

  it("split expenses pull your share, saying of what", async () => {
    v.render(
      <PullSpendingModal
        ledgers={[{ id: "trip" } as Ledger]}
        uid="uid-me"
        authorDocId="doc-me"
        groupId="g1"
        day="2026-12-14"
        alreadyPulled={new Set()}
        onClose={() => {}}
        onAdd={() => {}}
      />,
    );
    await v.settled();
    expect(document.body.textContent).toContain("dinner · food · my share of 3,000 JPY");
    await v.sizes("pull spending · split shares");
  });
});
