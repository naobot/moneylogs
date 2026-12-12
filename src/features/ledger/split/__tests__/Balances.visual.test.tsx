import { describe, expect, it, vi } from "vite-plus/test";
import { act } from "react";
import type { Ledger, LedgerEntry } from "@/types/ledger";

vi.mock("@/config/firebase-config", () => ({
  auth: {},
  db: {},
  storage: {},
  functions: {},
  analytics: null,
}));
vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({
    user: { id: "doc-me", userId: "uid-me", displayName: "Alice", timezone: "UTC" },
  }),
}));
const state = vi.hoisted(() => ({
  net: {} as Record<string, Record<string, number>>,
  payments: [] as unknown[],
}));
vi.mock("@/hooks/useLedgerBalances", () => ({
  useLedgerBalances: () => ({ balances: { byMonth: {}, net: state.net }, isLoading: false }),
}));
vi.mock("@/hooks/useLedgerPayments", () => ({
  useLedgerPayments: () => ({ payments: state.payments, isLoading: false }),
}));
vi.mock("@/hooks/useFormerMemberNames", () => ({
  useFormerMemberNames: () => new Map([["uid-jo", "Jo"]]),
}));
vi.mock("@/hooks/useLedgerEntryQuery", () => ({
  useLedgerEntryQuery: () => ({
    addEntry: { mutate: vi.fn(), isLoading: false },
    editEntry: { mutate: vi.fn(), isLoading: false },
    deleteEntry: { mutate: vi.fn(), isLoading: false },
  }),
}));
const NAMES: Record<string, string> = { "doc-me": "Alice", "doc-sam": "Sam", "doc-kai": "Kai" };
vi.mock("@/hooks/useProfiles", () => ({
  useProfiles: () => ({ profiles: new Map(), isLoading: false }),
  profileName: (_: unknown, id: string) => NAMES[id],
}));

import { BalancesBody } from "@/features/ledger/split/LedgerBalances";
import { useVisualHarness } from "@/test/visual";

const ref = (id: string) => ({ id }) as unknown as NonNullable<Ledger["members"]>[number];

const trip = {
  id: "trip",
  title: "kyoto trip",
  defaultCurrency: "JPY",
  members: [ref("doc-me"), ref("doc-sam"), ref("doc-kai")],
  memberUids: ["uid-me", "uid-sam", "uid-kai"],
  split: { on: true, since: "2026-12-05" },
} as unknown as Ledger;

const payment = (extra: Partial<LedgerEntry>) =>
  ({
    kind: "payment",
    categoryId: "__payments",
    currency: "JPY",
    month: "2026-12",
    ...extra,
  }) as LedgerEntry;

/** The balances view (mockups Balances + BalancesWide), body only: the shell is the log's. */
describe("balances (visual)", () => {
  const v = useVisualHarness();

  it("owed and owing, someone who left, and payments", async () => {
    state.net = {
      "uid-me": { JPY: 6200, USD: -12.5 },
      "uid-sam": { JPY: -4100 },
      "uid-kai": { JPY: -2400, USD: 12.5 },
      "uid-jo": { JPY: 300 },
    };
    state.payments = [
      payment({
        id: "p1",
        from: "uid-kai",
        to: "uid-me",
        amount: 3000,
        date: "2026-12-07",
        note: "cash at the station",
        authorUid: "uid-kai",
      }),
      payment({
        id: "p2",
        from: "uid-me",
        to: "uid-sam",
        amount: 1800,
        date: "2026-12-06",
        authorUid: "uid-me",
      }),
    ];
    v.render(
      <div style={{ maxWidth: 520 }}>
        <BalancesBody ledger={trip} today="2026-12-10" aside={null} />
      </div>,
    );
    const text = v.container.textContent ?? "";
    expect(text).toContain("you're owed");
    expect(text).toContain("and you owe 12.5 USD");
    expect(text).toContain("Jo · not in the log");
    // Your own payments can be edited from here; others' can't.
    expect(v.container.querySelectorAll(".Balances__payment--mine")).toHaveLength(1);
    await v.sizes("balances · owed, owing, former member");
  });

  it("all square, with the settle sheet open", async () => {
    state.net = {};
    state.payments = [];
    v.render(
      <div style={{ maxWidth: 520 }}>
        <BalancesBody ledger={trip} today="2026-12-10" aside={null} />
      </div>,
    );
    expect(v.container.textContent).toContain("all square");
    await v.sizes("balances · all square");
    const record = [...v.container.querySelectorAll<HTMLElement>("button, a")].find(
      (b) => b.textContent === "record one",
    )!;
    act(() => record.click());
    await v.sizes("balances · record a payment");
  });
});
