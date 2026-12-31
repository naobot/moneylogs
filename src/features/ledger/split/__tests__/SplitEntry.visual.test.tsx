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
import type { EntryFormValues } from "@/utils/ledgerEntries";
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

const sheetDefault = () => ({
  parts: { "uid-me": 1, "uid-sam": 1, "uid-kai": 1 },
  note: "Food uses the log's split: equal.",
});

/** Opens the folded add form, if it's folded. */
const unfold = (container: HTMLElement) => {
  const bar = container.querySelector<HTMLButtonElement>(".EntryForm__bar");
  if (bar) act(() => bar.click());
};

const addForm = (
  splitting: EntrySplitting,
  extra: { paidBy?: string; split?: EntryFormValues["split"] } = {},
) => (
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
        ...extra,
      }}
      isSaving={false}
      onSubmit={async () => {}}
      splitting={splitting}
    />
  </div>
);

/**
 * The entry form's [÷] and chip, and the split sheet with who paid (mockups SplitSheet,
 * PaidBy). An entry that isn't split looks as it did before split costs (review).
 */
describe("splitting an entry (visual)", () => {
  const v = useVisualHarness();

  it("the split sheet, by amounts", async () => {
    v.render(
      <SplitSheet
        isOpen
        onClose={() => {}}
        split={{ parts: { "uid-me": 4000, "uid-sam": 5000 }, mode: "exact" }}
        paidBy={undefined}
        payers={[]}
        defaultFor={sheetDefault}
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

  it("the add form, nothing split: [÷] beside [↻], and paid by you", async () => {
    v.render(addForm({ ...personal, addPerson: async () => "p-new0000001" }));
    unfold(v.container);
    expect(v.container.querySelector(".EntryForm__splitButton")).not.toBeNull();
    expect(v.container.querySelector(".EntryForm__splitChip")).toBeNull();
    expect(v.container.querySelector(".PaidByLine")?.textContent).toContain("paid by");
    await v.sizes("add form · not split");
  });

  it("the add form with nobody else to have paid: only [÷]", async () => {
    v.render(
      addForm({
        ...personal,
        log: { ...personal.log, peopleIds: [] },
        participants: [personal.participants[0]],
        addPerson: async () => "p-new0000001",
      }),
    );
    unfold(v.container);
    expect(v.container.querySelector(".EntryForm__splitButton")).not.toBeNull();
    expect(v.container.querySelector(".PaidByLine")).toBeNull();
    await v.sizes("add form · nobody else");
  });

  it("the add form in a personal log, paid by Mum", async () => {
    v.render(addForm(personal, { paidBy: "p-mum0000001" }));
    unfold(v.container);
    expect(v.container.querySelector(".EntryForm__splitChip")).toBeNull();
    expect(v.container.querySelector(".PaidByLine__effect")?.textContent).toBe(
      "You owe Mum 4,500 JPY. Your 4,500 JPY counts as your Food spending.",
    );
    await v.sizes("add form · paid by Mum");
  });

  it("the add form, paid by Mum and all mine", async () => {
    v.render(
      addForm(personal, {
        paidBy: "p-mum0000001",
        split: { parts: { "uid-me": 1 }, mode: "mine" },
      }),
    );
    unfold(v.container);
    expect(v.container.querySelector(".PaidByLine__effect")?.textContent).toBe(
      "You owe Mum 9,000 JPY. All of it counts as your Food spending.",
    );
    await v.sizes("add form · paid by Mum, all mine");
  });

  it("wide: paid by on its own line, under the date and above the fields", async () => {
    await v.viewport({ width: 1440, height: 900 });
    v.render(<div style={{ maxWidth: 800 }}>{addForm(personal, { paidBy: "p-mum0000001" })}</div>);
    unfold(v.container);
    await v.settled();
    const date = v.container.querySelector(".EntryForm__cell--date")!.getBoundingClientRect();
    const paid = v.container.querySelector(".EntryForm__cell--paid")!.getBoundingClientRect();
    const category = v.container
      .querySelector(".EntryForm__cell--category")!
      .getBoundingClientRect();
    expect(paid.top).toBeGreaterThanOrEqual(date.bottom - 1);
    expect(paid.bottom).toBeLessThanOrEqual(category.top + 1);
    await v.snapshot("add form wide · paid by Mum");
  });

  it("wide: a split picked by hand, its chip between the date and [÷]", async () => {
    await v.viewport({ width: 1440, height: 900 });
    v.render(
      <div style={{ maxWidth: 800 }}>
        {addForm(personal, {
          split: { parts: { "uid-me": 2, "p-mum0000001": 1 }, mode: "shares" },
        })}
      </div>,
    );
    unfold(v.container);
    await v.settled();
    const date = v.container.querySelector(".EntryForm__cell--date")!.getBoundingClientRect();
    const chip = v.container.querySelector(".EntryForm__splitChip")!.getBoundingClientRect();
    const tools = v.container.querySelector(".EntryForm__tools")!.getBoundingClientRect();
    expect(chip.left).toBeGreaterThanOrEqual(date.right - 1);
    expect(chip.right).toBeLessThanOrEqual(tools.left + 1);
    await v.snapshot("add form wide · custom split");
  });

  it("the split sheet with paid by Mum", async () => {
    v.render(
      <SplitSheet
        isOpen
        onClose={() => {}}
        split={null}
        paidBy="p-mum0000001"
        payers={[personal.participants[1]]}
        defaultFor={() => ({
          parts: { "uid-me": 1, "p-mum0000001": 1 },
          note: "Mum paid, so it's split half and half with you.",
        })}
        participants={personal.participants}
        you="uid-me"
        amount={9000}
        currency="JPY"
        onAddPerson={async () => "p-new0000001"}
        onDone={() => {}}
      />,
    );
    expect(document.body.textContent).toContain("You owe Mum 4,500 JPY.");
    await v.sizes("split sheet · paid by Mum");
  });

  it("the split sheet, adding who paid", async () => {
    v.render(
      <SplitSheet
        isOpen
        onClose={() => {}}
        split={null}
        paidBy={undefined}
        payers={[]}
        defaultFor={() => ({
          parts: { "uid-me": 1 },
          note: "Food uses the log's split: just you.",
        })}
        participants={[personal.participants[0]]}
        you="uid-me"
        amount={1200}
        currency="JPY"
        onAddPerson={async () => "p-new0000001"}
        onDone={() => {}}
      />,
    );
    const paidBy = [...document.querySelectorAll<HTMLButtonElement>('[role="combobox"]')].find(
      (b) => b.value === "",
    )!;
    act(() => paidBy.click());
    act(() =>
      document.querySelector<HTMLElement>('[role="option"][data-value="__add_person"]')!.click(),
    );
    await v.settled();
    expect(document.querySelector(".SplitSheet__add")?.textContent).toContain("who paid?");
    await v.sizes("split sheet · someone new paid");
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

  it("entry rows in a personal log: each counts your share, the price beside it", async () => {
    const half = { parts: { "uid-me": 1, "p-mum0000001": 1 }, mode: "equal" as const };
    const entry = (id: string, fields: Partial<LedgerEntry>) =>
      ({
        id,
        currency: "CAD",
        categoryId: "food",
        date: "2026-12-31",
        month: "2026-12",
        authorUid: "uid-me",
        authorName: "Alice",
        ...fields,
      }) as LedgerEntry;
    v.render(
      <EntryList
        entries={[
          entry("a", { amount: 40, note: "lunch", split: half }),
          entry("b", { amount: 30, note: "ramen", paidBy: "p-mum0000001", split: half }),
          entry("c", {
            amount: 24,
            note: "museum",
            categoryId: "travel",
            paidBy: "p-mum0000001",
            split: { parts: { "uid-me": 1 }, mode: "mine" },
          }),
        ]}
        categories={CATEGORIES}
        currentUid="uid-me"
        today="2026-12-31"
        showAuthors={false}
        isSavingEdit={false}
        isDeleting={false}
        onEdit={async () => {}}
        onDelete={async () => {}}
        splitting={personal}
      />,
    );
    const rows = [...v.container.querySelectorAll(".EntryList__row")].map((r) => r.textContent);
    expect(rows.find((r) => r?.includes("lunch"))).toContain("of 40 CAD");
    expect(rows.find((r) => r?.includes("lunch"))).toContain("20 CAD");
    expect(rows.find((r) => r?.includes("ramen"))).toContain("paid by Mum · of 30 CAD");
    expect(rows.find((r) => r?.includes("museum"))).toContain("paid by Mum · all mine");
    expect(v.container.querySelector(".EntryList__day")?.textContent).toContain("59 CAD");
    await v.sizes("entry rows · your share");
  });
});
