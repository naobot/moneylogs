import { describe, expect, it, vi } from "vite-plus/test";
import { act } from "react";
import type { Ledger } from "@/types/ledger";

vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({ user: { id: "doc-me", userId: "uid-me", timezone: "UTC" } }),
}));
vi.mock("@/hooks/useLedgerSplitQuery", () => ({
  PersonChangeError: class extends Error {},
  useLedgerSplitQuery: () => ({
    updateSplit: { mutate: vi.fn(), isLoading: false },
    addPerson: { mutate: vi.fn(), isLoading: false },
    renamePerson: { mutate: vi.fn(), isLoading: false },
    removePerson: { mutate: vi.fn(), isLoading: false },
    restorePerson: { mutate: vi.fn(), isLoading: false },
  }),
}));
// The "how splitting works" slides record when they're seen; stubbed so no Firebase app
// starts (CI has no key).
vi.mock("@/hooks/useUserQuery", () => ({ updateUserFields: vi.fn(async () => {}) }));
vi.mock("@/hooks/useToastContext", () => ({ useToastContext: () => ({ showToast: vi.fn() }) }));
vi.mock("@/hooks/useLedgerBalances", () => ({
  useLedgerBalances: () => ({
    balances: { byMonth: {}, net: { "p-mum0000001": { JPY: -4500 } } },
    isLoading: false,
  }),
}));
const NAMES: Record<string, string> = { "doc-me": "Alice", "doc-sam": "Sam", "doc-kai": "Kai" };
vi.mock("@/hooks/useProfiles", () => ({
  useProfiles: () => ({ profiles: new Map(), isLoading: false }),
  profileName: (_: unknown, id: string) => NAMES[id],
}));

import SplitSection from "@/features/ledger/split/SplitSection";
import { useVisualHarness } from "@/test/visual";
import "@/features/logActions/LogActions.scss";

const ref = (id: string) => ({ id }) as unknown as NonNullable<Ledger["members"]>[number];
const people = [
  { id: "p-mum0000001", name: "Mum", addedBy: "uid-me" },
  { id: "p-dana000001", name: "Dana", addedBy: "uid-me" },
];

const trip = {
  id: "trip",
  title: "kyoto trip",
  members: [ref("doc-me"), ref("doc-sam"), ref("doc-kai")],
  memberUids: ["uid-me", "uid-sam", "uid-kai"],
  split: { on: true, since: "2026-12-05", weights: { "uid-me": 2, "uid-sam": 1, "uid-kai": 1 } },
} as unknown as Ledger;

const personal = {
  id: "personal",
  title: "my spending",
  members: [ref("doc-me")],
  memberUids: ["uid-me"],
  split: { on: true, since: "2026-12-01" },
  people,
  peopleIds: people.map((p) => p.id),
} as unknown as Ledger;

/** Manage's split costs section (mockups ManageSplit + PeopleManage). */
describe("split costs in Manage (visual)", () => {
  const v = useVisualHarness();

  it("a shared trip with its proportions open", async () => {
    v.render(
      <div className="LogActions" style={{ maxWidth: 420 }}>
        <SplitSection ledger={trip} />
      </div>,
    );
    const toggle = v.container.querySelector<HTMLButtonElement>(".SplitSection__toggle")!;
    act(() => toggle.click());
    await v.sizes("split costs · shared, proportions open");
  });

  it("a personal log with people without an account", async () => {
    v.render(
      <div className="LogActions" style={{ maxWidth: 420 }}>
        <SplitSection ledger={personal} />
      </div>,
    );
    await v.sizes("split costs · personal, people");
  });

  it("a removed person owing again, with the way to put them back", async () => {
    const reopened = {
      ...personal,
      people: [{ ...people[0], removed: true }, people[1]],
    } as unknown as Ledger;
    v.render(
      <div className="LogActions" style={{ maxWidth: 420 }}>
        <SplitSection ledger={reopened} />
      </div>,
    );
    expect(v.container.textContent).toContain("removed, but");
    expect(v.container.textContent).toContain("put back");
    await v.sizes("split costs · removed person owing again");
  });
});
