import { describe, it, expect, vi } from "vite-plus/test";
import { act } from "react";

vi.mock("@/config/firebase-config", () => ({
  auth: {},
  db: {},
  storage: {},
  functions: {},
  analytics: null,
}));
import EntryForm, { type EntrySplitting } from "@/features/ledger/components/EntryForm";
import EntryList from "@/features/ledger/components/EntryList";
import SplitSheet from "@/features/ledger/split/SplitSheet";
import { LedgerCategory, LedgerEntry } from "@/types/ledger";
import { useVisualHarness } from "@/test/visual";
import type { Participant } from "@/utils/split";
import "@/features/ledger/components/Ledger.scss";

const CATEGORIES: LedgerCategory[] = [
  { id: "food", name: "Food", order: 0 },
  { id: "travel", name: "Travel", order: 1 },
];

const trip: Participant[] = [
  { id: "uid-me", name: "Alice", kind: "member", you: true },
  { id: "uid-sam", name: "Sam", kind: "member", you: false },
  { id: "uid-kai", name: "Kai", kind: "member", you: false },
];

const personal: EntrySplitting = {
  log: {
    split: { on: true, since: "2026-12-01" },
    memberUids: ["uid-me"],
    peopleIds: ["p-mum0000001"],
  },
  participants: [
    { id: "uid-me", name: "Alice", kind: "member", you: true },
    { id: "p-mum0000001", name: "Mum", kind: "person", you: false },
  ],
  you: "uid-me",
  nameOf: (id) => (id === "uid-me" ? "you" : "Mum"),
};

/** The entry form's split chip, paid by, and the split sheet (mockups SplitSheet, PaidBy). */
describe("splitting an entry (visual)", () => {
  const v = useVisualHarness();

  it("the split sheet, by amounts", async () => {
    v.render(
      <SplitSheet
        isOpen
        onClose={() => {}}
        split={{ parts: { "uid-me": 4000, "uid-sam": 5000 }, mode: "exact" }}
        youPaid
        defaultParts={{ "uid-me": 1, "uid-sam": 1, "uid-kai": 1 }}
        defaultNote="Food uses the log's split: equal."
        participants={trip}
        you="uid-me"
        amount={9000}
        currency="JPY"
        onDone={() => {}}
      />,
    );
    expect(document.body.textContent).toContain("adds up to 9,000 JPY ✓");
    await v.sizes("split sheet · amounts");
  });

  it("the add form in a personal log, paid by Mum", async () => {
    v.render(
      <div style={{ minHeight: 420 }}>
        <EntryForm
          mode="add"
          categories={CATEGORIES}
          initial={{
            kind: "spend",
            amount: "9000",
            currency: "JPY",
            categoryId: "food",
            date: "2026-12-10",
            note: "lunch",
            paidBy: "p-mum0000001",
          }}
          isSaving={false}
          onSubmit={async () => {}}
          splitting={personal}
        />
      </div>,
    );
    const bar = v.container.querySelector<HTMLButtonElement>(".EntryForm__bar");
    if (bar) act(() => bar.click());
    expect(v.container.textContent).toContain("÷ you and Mum · 4,500 JPY each");
    expect(v.container.textContent).toContain("You owe Mum 4,500 JPY.");
    await v.sizes("add form · paid by Mum");
  });

  it("entry rows: just mine, just Bob's, custom", async () => {
    const bali: EntrySplitting = {
      log: { split: { on: true, since: "2026-12-01" }, memberUids: ["uid-me", "uid-bob"] },
      participants: [
        { id: "uid-me", name: "Alice", kind: "member", you: true },
        { id: "uid-bob", name: "Bob", kind: "member", you: false },
      ],
      you: "uid-me",
      nameOf: (id) => (id === "uid-me" ? "you" : "Bob"),
    };
    const entry = (id: string, fields: Partial<LedgerEntry>) =>
      ({
        id,
        currency: "USD",
        categoryId: "food",
        date: "2026-12-07",
        month: "2026-12",
        authorName: fields.authorUid === "uid-bob" ? "Bob" : "Alice",
        ...fields,
      }) as LedgerEntry;
    v.render(
      <EntryList
        entries={[
          entry("a", {
            amount: 150,
            authorUid: "uid-bob",
            note: "Surf lesson",
            categoryId: "travel",
            split: { parts: { "uid-bob": 1 }, mode: "mine" },
          }),
          entry("b", {
            amount: 60,
            authorUid: "uid-bob",
            note: "Scooter",
            split: { parts: { "uid-me": 2, "uid-bob": 1 }, mode: "shares" },
          }),
          entry("c", {
            amount: 12,
            authorUid: "uid-me",
            note: "Postcards",
            split: { parts: { "uid-me": 1 }, mode: "mine" },
          }),
        ]}
        categories={CATEGORIES}
        currentUid="uid-me"
        today="2026-12-10"
        showAuthors
        isSavingEdit={false}
        isDeleting={false}
        onEdit={async () => {}}
        onDelete={async () => {}}
        splitting={bali}
      />,
    );
    const text = v.container.textContent ?? "";
    expect(text).toContain("just Bob's");
    expect(text).toContain("just mine");
    expect(text).toContain("÷ custom");
    await v.sizes("entry rows · split marks");
  });
});
