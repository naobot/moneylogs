import { describe, it, expect, vi } from "vite-plus/test";
import { act } from "react";
import { LedgerCategory } from "@/types/ledger";

vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({ user: { id: "doc-me", userId: "uid-me", timezone: "UTC" } }),
}));
vi.mock("@/hooks/useLedgerScheduleQuery", () => ({
  useLedgerScheduleQuery: () => ({
    addSchedule: { mutate: vi.fn() },
    updateSchedule: { mutate: vi.fn() },
    deleteSchedule: { mutate: vi.fn() },
  }),
}));
vi.mock("@/hooks/useProfiles", () => ({
  useProfiles: () => ({ profiles: new Map(), isLoading: false }),
  profileName: () => undefined,
}));

import ScheduledPayments from "@/features/ledger/components/ScheduledPayments";
import { choose } from "@/test/select";
import { useVisualHarness } from "@/test/visual";
// The form's layout lives with the rest of the ledger's.
import "@/features/ledger/components/Ledger.scss";

const HOUSING: LedgerCategory = { id: "housing", name: "Housing", order: 0 };

/** The new-payment form: its currency, repeat, month and day are drawn inline selects. */
describe("scheduled payments (visual)", () => {
  const v = useVisualHarness();

  it("picks a yearly payment's month and day from drawn lists", async () => {
    v.render(
      <div style={{ minHeight: 560 }}>
        <ScheduledPayments ledgerId="l1" category={HOUSING} schedules={[]} defaultCurrency="CAD" />
      </div>,
    );
    const add = Array.from(v.container.querySelectorAll("button")).find(
      (b) => b.textContent === "[+ scheduled payment]",
    )!;
    act(() => add.click());
    const byLabel = (label: string) =>
      v.container.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;
    choose(byLabel("Repeats"), "year");
    expect(byLabel("Month")).not.toBeNull();
    // Leave the day list open, so the shot shows it under its control.
    act(() => byLabel("Day").click());
    await v.settled();
    expect(document.querySelector('[role="listbox"]')).not.toBeNull();
    await v.sizes("scheduled payment · day list open");
  });
});
