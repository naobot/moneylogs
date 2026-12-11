import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";

vi.mock("@/config/firebase-config", () => ({
  auth: {},
  db: {},
  storage: {},
  functions: {},
  analytics: null,
}));
const flight = vi.hoisted(() => ({ saving: false }));
const track = vi.hoisted(() => vi.fn());
vi.mock("@/utils/analytics", () => ({ track }));
const addEntry = vi.fn(async (_args: unknown) => "new-id");
const editEntry = vi.fn(async (_args: unknown) => true);
const deleteEntry = vi.fn(async (_args: unknown) => true);
vi.mock("@/hooks/useLedgerEntryQuery", () => ({
  useLedgerEntryQuery: () => ({
    addEntry: { mutate: addEntry, isLoading: flight.saving },
    editEntry: { mutate: editEntry, isLoading: false },
    deleteEntry: { mutate: deleteEntry, isLoading: false },
  }),
}));
import SettleSheet, { type SettleStart } from "@/features/ledger/split/SettleSheet";
import type { LedgerEntry } from "@/types/ledger";
import { type BalanceRow, settleUpFor } from "@/utils/balances";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const MUM = "p-mum0000001";
const net = { alice: { JPY: 4100 }, sam: { JPY: -4100 } };
const candidates: BalanceRow[] = [
  { id: "sam", name: "Sam", you: false, standing: "member", amounts: { JPY: -4100 } },
  { id: MUM, name: "Mum", you: false, standing: "person", amounts: {} },
];

const text = () => document.body.textContent ?? "";
const button = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (b) => b.textContent?.trim().toLowerCase() === label.toLowerCase(),
  );
const click = (el: Element | undefined | null) => {
  if (!el) throw new Error("not found");
  act(() => (el as HTMLElement).click());
};

/** Recording a payment (split costs, PR 4): what it writes, and the lines it shows. */
describe("SettleSheet", () => {
  let container: HTMLDivElement;
  let root: Root;
  let onClose: ReturnType<typeof vi.fn<() => void>>;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    onClose = vi.fn(() => {});
    addEntry.mockClear();
    track.mockClear();
    flight.saving = false;
    editEntry.mockClear();
    deleteEntry.mockClear();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const open = (start: SettleStart) =>
    act(() =>
      root.render(
        <SettleSheet
          start={start}
          onClose={onClose}
          ledgerId="trip"
          defaultCurrency="JPY"
          author={{ uid: "alice", userDocId: "alice-doc", displayName: "Alice" }}
          candidates={candidates}
          plan={settleUpFor(net, "alice")}
          net={net}
          today="2026-12-10"
          from="balances"
        />,
      ),
    );

  it("fills in what's owed and records it as a payment to you", async () => {
    open({ kind: "new", other: "sam", currency: "JPY", direction: "in" });
    expect(document.querySelector<HTMLInputElement>('input[inputmode="decimal"]')?.value).toBe(
      "4100",
    );
    expect(text()).toContain("Sam owes you 4,100 JPY.");
    expect(text()).toContain("Being paid back comes off your spending");
    expect(text()).toContain("Sam gets a notification.");
    await act(async () => button("Record")!.click());
    expect(addEntry).toHaveBeenCalledWith({
      ledgerId: "trip",
      author: { uid: "alice", userDocId: "alice-doc", displayName: "Alice" },
      input: {
        amount: 4100,
        currency: "JPY",
        categoryId: "__payments",
        kind: "payment",
        date: "2026-12-10",
        note: undefined,
        from: "sam",
        to: "alice",
      },
    });
    expect(onClose).toHaveBeenCalled();
  });

  it("turns around for a payment you made, with nothing suggested when you owe nothing", async () => {
    open({ kind: "new", other: "sam", currency: "JPY", direction: "in" });
    click(button("I paid"));
    expect(text()).toContain("who you paid");
    expect(text()).toContain("You don't owe Sam anything in JPY");
    expect(text()).toContain("Paying counts as spending");
    expect(button("Record")!.disabled).toBe(true);
  });

  it("edits a saved payment and can delete it", async () => {
    const saved = {
      id: "pay1",
      kind: "payment",
      categoryId: "__payments",
      from: "alice",
      to: MUM,
      amount: 2000,
      currency: "JPY",
      date: "2026-12-08",
      month: "2026-12",
      note: "lunch money",
      authorUid: "alice",
    } as unknown as LedgerEntry;
    open({ kind: "edit", entry: saved });
    expect(text()).toContain("who you paid");
    // A person without an account has no inbox.
    expect(text()).not.toContain("gets a notification");
    await act(async () => button("Save")!.click());
    // Edits count too, marked as such (aggregate only).
    expect(track).toHaveBeenCalledWith("payment_recorded", {
      direction: "out",
      with: "person",
      from: "balances",
      edited: true,
    });
    expect(editEntry).toHaveBeenCalledWith(
      expect.objectContaining({
        entryId: "pay1",
        input: expect.objectContaining({
          from: "alice",
          to: MUM,
          amount: 2000,
          note: "lunch money",
        }),
      }),
    );
    open({ kind: "edit", entry: saved });
    click(button("Delete payment"));
    expect(text()).toContain("The balances go back");
    await act(async () => button("Delete")!.click());
    expect(deleteEntry).toHaveBeenCalledWith({ ledgerId: "trip", entryId: "pay1" });
  });

  it("holds the sheet open while a payment is being saved (PR #423 review)", () => {
    flight.saving = true;
    open({ kind: "new", other: "sam", currency: "JPY", direction: "in" });
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    expect(onClose).not.toHaveBeenCalled();
    expect(document.querySelector<HTMLButtonElement>(".Modal__button--close")!.disabled).toBe(true);
    flight.saving = false;
    open({ kind: "new", other: "sam", currency: "JPY", direction: "in" });
    expect(document.querySelector<HTMLButtonElement>(".Modal__button--close")!.disabled).toBe(
      false,
    );
  });
});
