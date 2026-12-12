import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import EntryForm, {
  EntryFormValues,
  EntryRepeatOptions,
} from "@/features/ledger/components/EntryForm";
import { LedgerCategory } from "@/types/ledger";
import { choose } from "@/test/select";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CATEGORIES: LedgerCategory[] = [
  { id: "food", name: "Food", order: 0 },
  { id: "rent", name: "Rent", order: 1, fixed: true },
];

const INITIAL: EntryFormValues = {
  kind: "spend",
  amount: "",
  currency: "JPY",
  categoryId: "food",
  date: "2026-12-06",
  note: "",
};

/** The add form's [↻]: repeat this entry (RepeatEntryModal), acted on by Add. */
describe("EntryForm: repeat this entry", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (
    props: Partial<Parameters<typeof EntryForm>[0]> = {},
    repeat: Partial<EntryRepeatOptions> = {},
  ) => {
    const onSubmit = vi.fn(async () => {});
    const onOpen = vi.fn();
    act(() =>
      root.render(
        <EntryForm
          mode="add"
          categories={CATEGORIES}
          initial={INITIAL}
          isSaving={false}
          onSubmit={onSubmit}
          repeatOptions={{ today: "2026-12-06", scheduleCount: () => 0, onOpen, ...repeat }}
          {...props}
        />,
      ),
    );
    const bar = container.querySelector<HTMLButtonElement>(".EntryForm__bar");
    if (bar) act(() => bar.click());
    return { onSubmit, onOpen };
  };

  const button = (label: string, within: ParentNode = document) =>
    Array.from(within.querySelectorAll<HTMLButtonElement>("button")).find(
      (b) => b.textContent === label || b.getAttribute("aria-label") === label,
    );
  const repeatButton = () => button("Repeat this entry", container);
  const chip = () => container.querySelector(".EntryForm__repeatChip");
  const modal = () => document.querySelector<HTMLElement>(".RepeatEntryModal");
  const fixedSwitch = () => modal()!.querySelector<HTMLButtonElement>('[role="switch"]')!;

  const setValue = (label: string, value: string) => {
    const byLabel = () => {
      const l = Array.from(container.querySelectorAll("label")).find(
        (el) => el.textContent === label,
      );
      return l ? document.getElementById(l.htmlFor) : null;
    };
    const el = (
      label === "amount"
        ? container.querySelector(".Amount__input")
        : (container.querySelector(`[aria-label="${label}"]`) ?? byLabel())
    ) as HTMLElement;
    if (el.getAttribute("role") === "combobox") return choose(el as HTMLButtonElement, value);
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      set.call(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };

  const openAndPick = (every: "monthly" | "yearly" | "never") => {
    act(() => repeatButton()!.click());
    act(() => button(every, modal()!)!.click());
  };
  const done = () => act(() => button("Done", modal()!)!.click());

  it("offers [↻] only in the open add form, for spending", () => {
    render();
    expect(repeatButton()).toBeTruthy();
    act(() => container.querySelector<HTMLButtonElement>('[role="switch"]')!.click());
    expect(repeatButton()).toBeUndefined();

    act(() =>
      root.render(
        <EntryForm
          mode="edit"
          categories={CATEGORIES}
          initial={INITIAL}
          isSaving={false}
          onSubmit={vi.fn()}
          onCancel={() => {}}
        />,
      ),
    );
    expect(repeatButton()).toBeUndefined();
  });

  it("repeats on the entry's date, makes the category fixed, and says so on the form", () => {
    const { onOpen } = render();
    openAndPick("monthly");
    expect(onOpen).toHaveBeenCalled();
    // Repeating needs a fixed category: no switch, it just says so.
    expect(modal()!.querySelector('[role="switch"]')).toBeNull();
    expect(modal()!.textContent).toContain("Food becomes a fixed cost");
    // Logged by hand today, so the schedule starts next month.
    expect(modal()!.textContent).toContain("from 6 jan 2027");
    done();
    expect(chip()?.textContent).toContain("↻ monthly · 6th");
    expect(repeatButton()!.getAttribute("aria-pressed")).toBe("true");
  });

  it("follows the entry's date until a day is picked", () => {
    render();
    openAndPick("monthly");
    done();
    setValue("date", "2026-12-20");
    expect(chip()?.textContent).toContain("monthly · 20th");
  });

  it("passes the repeat to Add, then clears it for the next entry", async () => {
    const { onSubmit } = render();
    openAndPick("yearly");
    done();
    setValue("amount", "1200");
    await act(async () => button("Add", container)!.click());
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ amount: 1200 }), {
      // Not makeFixed: Add makes whichever category it ends up in fixed (Ledger).
      repeat: { every: "year", month: 12, day: 6 },
    });
    expect(chip()).toBeNull();
  });

  it("doesn't ask to make a fixed category fixed", async () => {
    const { onSubmit } = render({ initial: { ...INITIAL, categoryId: "rent" } });
    openAndPick("monthly");
    done();
    setValue("amount", "80000");
    await act(async () => button("Add", container)!.click());
    expect(onSubmit).toHaveBeenCalledWith(expect.anything(), {
      repeat: { every: "month", day: 6 },
    });
  });

  it("can just make the category fixed, and × drops it all", async () => {
    const { onSubmit } = render();
    act(() => repeatButton()!.click());
    act(() => fixedSwitch().click());
    done();
    expect(chip()?.textContent).toContain("fixed cost");
    act(() => button("Don't make it a fixed cost", container)!.click());
    expect(chip()).toBeNull();
    setValue("amount", "500");
    await act(async () => button("Add", container)!.click());
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ amount: 500 }));
    expect(onSubmit.mock.calls[0]).toHaveLength(1);
  });

  it("won't repeat an entry someone else paid, but can still make its category fixed (#421)", async () => {
    const { onSubmit } = render({ initial: { ...INITIAL, paidBy: "mum" } });
    openAndPick("monthly");
    done();
    setValue("amount", "80000");
    expect(container.textContent).toContain("A repeat logs every copy as paid by you");
    await act(async () => button("Add", container)!.click());
    expect(onSubmit).not.toHaveBeenCalled();

    act(() => button("Don't repeat", container)!.click());
    act(() => repeatButton()!.click());
    act(() => fixedSwitch().click());
    done();
    expect(container.textContent).not.toContain("A repeat logs every copy");
    await act(async () => button("Add", container)!.click());
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ paidBy: "mum" }), {
      makeFixed: true,
    });
  });

  it("won't repeat an entry with a split picked by hand", async () => {
    const { onSubmit } = render({
      initial: { ...INITIAL, split: { mode: "mine", parts: { me: 1 } } },
    });
    openAndPick("monthly");
    done();
    setValue("amount", "500");
    await act(async () => button("Add", container)!.click());
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("can't repeat in a category that's full of scheduled payments", () => {
    render({}, { scheduleCount: () => 20 });
    openAndPick("monthly");
    // A greyed option: tapping it explains why instead of choosing it.
    expect(button("monthly", modal()!)!.hasAttribute("aria-pressed")).toBe(false);
    done();
    expect(chip()).toBeNull();
  });

  it("dropping the repeat leaves the fixed-cost switch as the user had it", () => {
    render();
    openAndPick("monthly");
    act(() => button("never", modal()!)!.click());
    expect(fixedSwitch().getAttribute("aria-checked")).toBe("false");
    done();
    expect(chip()).toBeNull();
  });

  it("keeps the repeat when the category changes, and Add makes no fixed claim", async () => {
    const { onSubmit } = render({ initial: { ...INITIAL, categoryId: "rent" } });
    openAndPick("monthly");
    done();
    setValue("category", "food");
    setValue("amount", "900");
    await act(async () => button("Add", container)!.click());
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ categoryId: "food" }), {
      repeat: { every: "month", day: 6 },
    });
  });

  it("waits when the entry moves to a category that's full of scheduled payments", async () => {
    const { onSubmit } = render({}, { scheduleCount: (id) => (id === "rent" ? 20 : 0) });
    openAndPick("monthly");
    done();
    setValue("amount", "900");
    setValue("category", "rent");
    expect(button("Add", container)!.disabled).toBe(true);
    expect(container.textContent).toContain("Rent already has 20 scheduled payments");
    // Dropping the repeat lets it go.
    act(() => button("Don't repeat", container)!.click());
    expect(button("Add", container)!.disabled).toBe(false);
    await act(async () => button("Add", container)!.click());
    expect(onSubmit.mock.calls[0]).toHaveLength(1);
  });
});
