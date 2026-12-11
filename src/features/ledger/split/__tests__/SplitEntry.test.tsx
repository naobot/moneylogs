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
import EntryForm, { type EntrySplitting } from "@/features/ledger/components/EntryForm";
import type { EntryFormValues } from "@/utils/ledgerEntries";
import type { LedgerCategory, LedgerEntryInput } from "@/types/ledger";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CATEGORIES: LedgerCategory[] = [
  { id: "food", name: "Food", order: 0 },
  { id: "treats", name: "Treats", order: 1 },
];
const MUM = "p-mum0000001";

const trip: EntrySplitting = {
  log: {
    split: { on: true, since: "2026-12-05", weights: { me: 2, sam: 1 } },
    memberUids: ["me", "sam"],
    peopleIds: [MUM],
  },
  participants: [
    { id: "me", name: "Alice", kind: "member", you: true },
    { id: "sam", name: "Sam", kind: "member", you: false },
    { id: MUM, name: "Mum", kind: "person", you: false },
  ],
  you: "me",
  nameOf: (id) => ({ me: "you", sam: "Sam", [MUM]: "Mum" })[id] ?? "someone",
};

const lunch: EntryFormValues = {
  kind: "spend",
  amount: "90",
  currency: "CAD",
  categoryId: "food",
  date: "2026-12-10",
  note: "lunch",
};

/** The entry form's split controls (PR #420 review). */
describe("splitting an entry", () => {
  let container: HTMLDivElement;
  let root: Root;
  let onSubmit: ReturnType<typeof vi.fn<(input: LedgerEntryInput) => Promise<void>>>;
  let onCancel: ReturnType<typeof vi.fn<() => void>>;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    onSubmit = vi.fn(async (_input: LedgerEntryInput) => {});
    onCancel = vi.fn(() => {});
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const edit = (initial: EntryFormValues, splitting: EntrySplitting = trip) =>
    act(() =>
      root.render(
        <EntryForm
          mode="edit"
          categories={CATEGORIES}
          initial={initial}
          isSaving={false}
          onSubmit={onSubmit}
          onCancel={onCancel}
          splitting={splitting}
        />,
      ),
    );
  const change = (el: HTMLElement, value: string) => {
    const proto = Object.getPrototypeOf(el) as object;
    act(() => {
      Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
      el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
    });
  };
  const submit = async () => {
    const form = container.querySelector("form")!;
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
  };
  const openSheet = () =>
    act(() => container.querySelector<HTMLButtonElement>(".SplitChip")!.click());
  const sheet = () => document.querySelector(".SplitSheet");
  const button = (text: string) =>
    [...document.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) => b.textContent?.trim().toLowerCase() === text,
    )!;

  it("drops the split and payer of an entry moved before splitting started", async () => {
    edit({
      ...lunch,
      paidBy: MUM,
      split: { parts: { me: 1, [MUM]: 1 }, mode: "equal" },
    });
    change(container.querySelector<HTMLInputElement>('input[type="date"]')!, "2026-12-01");
    expect(container.querySelector(".SplitChip")).toBeNull();
    expect(container.textContent).toContain("isn't split");
    await submit();
    const input = onSubmit.mock.calls[0][0];
    expect(input.split).toBeUndefined();
    expect(input.paidBy).toBeUndefined();
  });

  it("won't save amounts that no longer add up to the total", async () => {
    edit({ ...lunch, amount: "200", split: { parts: { me: 30, sam: 60 }, mode: "exact" } });
    expect(container.textContent).toContain("add up to 90 CAD, not 200 CAD");
    await submit();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("keeps the proportions an entry was logged with when the sheet is left as it was", async () => {
    const logged = { parts: { me: 1, sam: 1 }, mode: "default" as const };
    edit({ ...lunch, split: logged });
    openSheet();
    act(() => button("done").click());
    await submit();
    expect(onSubmit.mock.calls[0][0].split).toEqual(logged);
  });

  it("offers just mine only when you paid", () => {
    edit({ ...lunch, paidBy: MUM });
    openSheet();
    expect(sheet()?.textContent).not.toContain("just mine");
  });

  it("closes only the sheet on Escape, not the edit", () => {
    edit(lunch);
    openSheet();
    const input = sheet()!.querySelector("input")!;
    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("keeps who paid when editing an entry that was already before the start", async () => {
    const split = { parts: { me: 1, [MUM]: 1 }, mode: "default" as const };
    edit({ ...lunch, date: "2026-12-01", paidBy: MUM, split });
    expect(container.textContent).not.toContain("isn't split");
    change(container.querySelector<HTMLElement>(".EntryForm__cell--note input")!, "lunch with Mum");
    await submit();
    const input = onSubmit.mock.calls[0][0];
    expect(input.paidBy).toBe(MUM);
    expect(input.split).toEqual(split);
  });

  it("keeps the shares an entry was logged with when recategorised while paused", async () => {
    const paused = { ...trip, log: { ...trip.log, split: { ...trip.log.split!, on: false } } };
    const logged = { parts: { me: 1, sam: 1 }, mode: "default" as const };
    edit({ ...lunch, split: logged }, paused);
    const category = [...container.querySelectorAll<HTMLButtonElement>('[role="combobox"]')].find(
      (b) => b.value === "food",
    )!;
    act(() => category.click());
    act(() => document.querySelector<HTMLElement>('[role="option"][data-value="treats"]')!.click());
    await submit();
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ categoryId: "treats", split: logged });
  });

  const combobox = (value: string) =>
    [...container.querySelectorAll<HTMLButtonElement>('[role="combobox"]')].find(
      (b) => b.value === value,
    )!;
  const pick = (from: string, to: string) => {
    act(() => combobox(from).click());
    act(() => document.querySelector<HTMLElement>(`[role="option"][data-value="${to}"]`)!.click());
  };

  it("lets a stamped default split follow a new category while splitting is on", async () => {
    edit({ ...lunch, split: { parts: { me: 2, sam: 1 }, mode: "default" } });
    pick("food", "treats");
    await submit();
    const input = onSubmit.mock.calls[0][0];
    expect(input.categoryId).toBe("treats");
    expect(input.split ?? null).toBeNull();
  });

  it("lets a stamped default split follow a new payer while splitting is on", async () => {
    edit({ ...lunch, split: { parts: { me: 2, sam: 1 }, mode: "default" } });
    pick("", MUM);
    await submit();
    const input = onSubmit.mock.calls[0][0];
    expect(input.paidBy).toBe(MUM);
    expect(input.split ?? null).toBeNull();
  });

  it("drops who paid when the entry becomes money in", async () => {
    edit({ ...lunch, paidBy: MUM });
    act(() => container.querySelector<HTMLButtonElement>('[role="switch"]')!.click());
    await submit();
    const input = onSubmit.mock.calls[0][0];
    expect(input.kind).toBe("credit");
    expect(input.paidBy).toBeUndefined();
  });

  it("names a payer who has since been removed from the log", () => {
    const OLD = "p-old0000001";
    edit({ ...lunch, paidBy: OLD }, { ...trip, nameOf: (id) => (id === OLD ? "Gran" : "someone") });
    expect(combobox(OLD).textContent).toContain("Gran");
    expect(container.querySelector(".PaidBy__effect")?.textContent).toContain("Gran");
  });

  it("says a solo log's cost someone else paid is split half and half", () => {
    const solo: EntrySplitting = {
      log: { split: { on: true, since: "2026-12-05" }, memberUids: ["me"], peopleIds: [MUM] },
      participants: [trip.participants[0], trip.participants[2]],
      you: "me",
      nameOf: trip.nameOf,
    };
    edit({ ...lunch, paidBy: MUM }, solo);
    openSheet();
    expect(sheet()?.textContent).toContain("Mum paid, so it's split half and half with you.");
    act(() => button("cancel")?.click());
  });

  // Adding someone from the form (split costs review): paid by → someone new…, or the
  // chip while nobody else is in the log.
  const alone = (addPerson?: (name: string) => Promise<string>): EntrySplitting => ({
    log: { split: { on: true, since: "2026-12-05" }, memberUids: ["me"], peopleIds: [] },
    participants: [trip.participants[0]],
    you: "me",
    nameOf: (id) => (id === "me" ? "you" : "someone who left"),
    addPerson,
  });
  const chip = () => container.querySelector<HTMLButtonElement>(".SplitChip");
  const typeName = (name: string) =>
    change(document.querySelector<HTMLInputElement>(".AddPersonSheet input")!, name);

  it("asks should split? while the split is the default and just yours", () => {
    edit(lunch, {
      ...trip,
      log: { ...trip.log, split: { on: true, since: "2026-12-05", weights: { me: 1 } } },
    });
    expect(chip()?.textContent).toContain("should split?");
    expect(chip()?.classList.contains("SplitChip--ask")).toBe(true);
  });

  it("says just mine once it's picked by hand", () => {
    edit({ ...lunch, split: { parts: { me: 1 }, mode: "mine" } });
    expect(chip()?.textContent).toContain("just mine");
    expect(chip()?.classList.contains("SplitChip--ask")).toBe(false);
  });

  it("shows no split row in a log with nobody else and no way to add them", () => {
    edit(lunch, alone());
    expect(chip()).toBeNull();
  });

  it("adds someone from paid by and makes them the payer", async () => {
    const addPerson = vi.fn(async (_name: string) => "p-gran000001");
    edit(lunch, alone(addPerson));
    expect(chip()?.textContent).toContain("should split?");
    pick("", "__add_person");
    expect(document.querySelector(".AddPersonSheet")).not.toBeNull();
    typeName("Gran");
    await act(async () => button("add").click());
    expect(addPerson).toHaveBeenCalledWith("Gran");
    expect(document.querySelector(".AddPersonSheet")).toBeNull();
    // Named straight away, before the log's snapshot has them.
    expect(container.textContent).toContain("Gran");
    await submit();
    expect(onSubmit.mock.calls[0][0].paidBy).toBe("p-gran000001");
  });

  it("from the chip, with nobody else yet: adds someone, then opens the split", async () => {
    const addPerson = vi.fn(async (_name: string) => "p-gran000001");
    edit(lunch, alone(addPerson));
    act(() => chip()!.click());
    typeName("Gran");
    await act(async () => button("add").click());
    expect(sheet()).not.toBeNull();
    act(() => button("cancel")?.click());
    await submit();
    expect(onSubmit.mock.calls[0][0].paidBy).toBeUndefined();
  });

  it("keeps the sheet open with the reason when the add is refused", async () => {
    const addPerson = vi.fn(async (_name: string): Promise<string> => {
      throw new Error("Someone in this log already has that name.");
    });
    edit(lunch, alone(addPerson));
    pick("", "__add_person");
    typeName("Mum");
    await act(async () => button("add").click());
    expect(document.querySelector(".AddPersonSheet")?.textContent).toContain(
      "already has that name",
    );
    act(() => button("cancel").click());
  });
});
