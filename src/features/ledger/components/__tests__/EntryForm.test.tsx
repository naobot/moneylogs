import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import EntryForm, {
  EDIT_CATEGORIES,
  EntryFormValues,
} from "@/features/ledger/components/EntryForm";
import { LedgerCategory } from "@/types/ledger";
import { INCOME_CATEGORY } from "@/utils/ledger";
import { choose, optionsOf } from "@/test/select";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CATEGORIES: LedgerCategory[] = [
  { id: "food", name: "Food", order: 0 },
  { id: "transport", name: "Transport", order: 1 },
  { id: "old", name: "Old stuff", order: 2, archived: true },
];

const INITIAL: EntryFormValues = {
  kind: "spend",
  amount: "",
  currency: "JPY",
  categoryId: "food",
  date: "2026-11-08",
  note: "",
};

describe("EntryForm", () => {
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

  const render = (props: Partial<Parameters<typeof EntryForm>[0]> = {}) => {
    const onSubmit = vi.fn(async () => {});
    act(() =>
      root.render(
        <EntryForm
          mode="add"
          categories={CATEGORIES}
          initial={INITIAL}
          isSaving={false}
          onSubmit={onSubmit}
          {...props}
        />,
      ),
    );
    // The add form starts folded into its bar (unless left open): open it.
    const bar = container.querySelector<HTMLButtonElement>(".EntryForm__bar");
    if (bar) act(() => bar.click());
    return onSubmit;
  };

  // Each control is found by its visible label (the currency cell and the date, which
  // has no visible label, by their aria-labels).
  const field = (label: string) => {
    const named =
      container.querySelector(`[aria-label="${label}"]`) ??
      container.querySelector(`[aria-label="${label.toLowerCase()}"]`);
    if (named) return named as HTMLInputElement | HTMLButtonElement;
    const l = Array.from(container.querySelectorAll("label")).find(
      (el) => el.textContent === label.toLowerCase(),
    );
    return document.getElementById(l!.htmlFor) as HTMLInputElement | HTMLButtonElement;
  };

  const setValue = (el: HTMLInputElement | HTMLButtonElement, value: string) => {
    // A select is a drawn list: open it and press the option.
    if (el.getAttribute("role") === "combobox") return choose(el, value);
    const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!;
    act(() => {
      descriptor.set?.call(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };

  const addButton = () =>
    Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Add")!;

  it("keeps Add disabled until the amount parses as a positive number", () => {
    render();
    expect(addButton().disabled).toBe(true);
    setValue(field("Amount"), "abc");
    expect(addButton().disabled).toBe(true);
    setValue(field("Amount"), "1,200");
    expect(addButton().disabled).toBe(false);
  });

  it("labels the note visibly and shows example placeholder text", () => {
    render();
    const note = field("Note") as HTMLInputElement;
    expect(note.labels?.[0]?.textContent).toBe("note");
    expect(note.placeholder).toBe("Example: coffee, new shoes, etc.");
  });

  it("only offers active categories when adding", () => {
    render();
    const options = optionsOf(field("Category")).map((o) => o.value);
    expect(options).toEqual(["food", "transport"]);
  });

  it("submits a parsed entry, then clears amount and note but keeps the rest", async () => {
    const onSubmit = render();
    setValue(field("Amount"), "1,200");
    setValue(field("Category"), "transport");
    setValue(field("Note"), "  Train  ");
    await act(async () => addButton().click());

    expect(onSubmit).toHaveBeenCalledWith({
      amount: 1200,
      currency: "JPY",
      categoryId: "transport",
      date: "2026-11-08",
      note: "Train",
    });
    expect(field("Amount").value).toBe("");
    expect(field("Note").value).toBe("");
    expect(field("Category").value).toBe("transport");
    expect(field("Date").value).toBe("2026-11-08");
  });

  const moneyIn = () => container.querySelector<HTMLButtonElement>('[role="switch"]')!;

  const oneOff = () => container.querySelector<HTMLButtonElement>(".EntryForm__oneOff");

  it("logs a one-off, says so beside the date, and starts the next entry counted", async () => {
    const onSubmit = render();
    expect(container.querySelector(".EntryBadge--oneOff")).toBeNull();
    act(() => oneOff()!.click());
    expect(oneOff()!.getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelector(".EntryBadge--oneOff")!.textContent).toContain("one-off");
    expect(container.querySelector('[aria-label="What\'s a one-off?"]')).not.toBeNull();
    setValue(field("Amount"), "180000");
    await act(async () => addButton().click());
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ oneOff: true }));
    expect(oneOff()!.getAttribute("aria-pressed")).toBe("false");
    expect(container.querySelector(".EntryBadge--oneOff")).toBeNull();
  });

  it("drops a one-off with [1×] again, and never offers one for income", () => {
    render();
    act(() => oneOff()!.click());
    act(() => oneOff()!.click());
    expect(oneOff()!.getAttribute("aria-pressed")).toBe("false");
    expect(container.querySelector(".EntryBadge--oneOff")).toBeNull();
    act(() => moneyIn().click());
    setValue(field("Category"), INCOME_CATEGORY);
    expect(oneOff()).toBeNull();
  });

  it("says a fixed cost or a scheduled one beside the date; a one-off says only that", () => {
    const fixed = [...CATEGORIES, { id: "housing", name: "Housing", order: 3 }];
    render({ categories: fixed });
    expect(container.querySelector(".EntryBadge")).toBeNull();
    setValue(field("Category"), "housing");
    expect(container.querySelector(".EntryBadge--fixed")!.textContent).toBe("fixed cost");
    expect(container.querySelector('[aria-label="What\'s a fixed cost?"]')).not.toBeNull();
    act(() => oneOff()!.click());
    expect(container.querySelectorAll(".EntryBadge")).toHaveLength(1);
    expect(container.querySelector(".EntryBadge--oneOff")).not.toBeNull();
  });

  it("says an entry a scheduled payment logged is scheduled, while editing it", () => {
    const fixed = [...CATEGORIES, { id: "housing", name: "Housing", order: 3 }];
    render({
      mode: "edit",
      categories: fixed,
      scheduled: true,
      onCancel: () => {},
      initial: { ...INITIAL, categoryId: "housing", amount: "95000" },
    });
    expect(container.querySelector(".EntryBadge--scheduled")!.textContent).toBe("scheduled");
    expect(container.querySelector(".EntryBadge--fixed")).toBeNull();
  });

  it("unmarks a one-off being edited, beside Save", async () => {
    const onSubmit = render({
      mode: "edit",
      onCancel: () => {},
      initial: { ...INITIAL, amount: "180000", oneOff: true },
    });
    const button = oneOff()!;
    expect(button.closest(".EntryForm__actions")).not.toBeNull();
    expect(button.getAttribute("aria-pressed")).toBe("true");
    act(() => button.click());
    const save = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === "Save",
    )!;
    await act(async () => save.click());
    expect(onSubmit).toHaveBeenCalledWith(expect.not.objectContaining({ oneOff: true }));
  });

  it("offers income only for money in, and logs a refund against a category", async () => {
    const onSubmit = render();
    const values = () => optionsOf(field("Category")).map((o) => o.value);
    expect(values()).not.toContain(INCOME_CATEGORY);

    act(() => moneyIn().click());
    expect(values()).toEqual([INCOME_CATEGORY, "food", "transport"]);
    setValue(field("Amount"), "300");
    await act(async () => addButton().click());
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 300, categoryId: "food", kind: "credit" }),
    );
    // The next entry is spending again.
    expect(moneyIn().getAttribute("aria-checked")).toBe("false");
  });

  it("logs income, then goes back to spending in a real category", async () => {
    const onSubmit = render();
    act(() => moneyIn().click());
    setValue(field("Category"), INCOME_CATEGORY);
    setValue(field("Amount"), "250000");
    await act(async () => addButton().click());
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ categoryId: INCOME_CATEGORY, kind: "credit" }),
    );
    expect(field("Category").value).toBe("food");
  });

  it("leaves income when money in is switched off", () => {
    render();
    act(() => moneyIn().click());
    setValue(field("Category"), INCOME_CATEGORY);
    act(() => moneyIn().click());
    expect(field("Category").value).toBe("food");
  });

  it("shows an error and keeps the values when saving fails", async () => {
    const onSubmit = vi.fn(async () => {
      throw new Error("permission-denied");
    });
    render({ onSubmit });
    setValue(field("Amount"), "5");
    await act(async () => addButton().click());
    expect(container.textContent).toContain("Couldn't save that entry");
    expect(field("Amount").value).toBe("5");
  });

  it("falls back to the first active category if the selected one is archived", () => {
    render({ initial: { ...INITIAL, categoryId: "transport" } });
    expect(field("Category").value).toBe("transport");
    render({
      initial: { ...INITIAL, categoryId: "transport" },
      categories: CATEGORIES.map((c) => (c.id === "transport" ? { ...c, archived: true } : c)),
    });
    expect(field("Category").value).toBe("food");
  });

  it("follows a change to the log's default currency while adding", () => {
    render();
    render({ initial: { ...INITIAL, currency: "USD" } });
    expect(field("Currency").value).toBe("USD");
  });

  it("keeps an entry's archived category selectable when editing it", () => {
    render({ mode: "edit", initial: { ...INITIAL, amount: "5", categoryId: "old" } });
    const select = field("Category");
    expect(select.value).toBe("old");
    expect(optionsOf(select).map((o) => o.label)).toContain("Old stuff (archived)");
  });

  it("offers edit categories… only when given a handler", () => {
    render();
    const texts = () => optionsOf(field("Category")).map((o) => o.label);
    expect(texts()).not.toContain("edit categories…");

    const onEditCategories = vi.fn();
    render({ onEditCategories });
    expect(texts()).toContain("edit categories…");
  });

  it("opens the categories window from the picker and keeps the chosen category", () => {
    const onEditCategories = vi.fn();
    render({ onEditCategories });
    const select = field("Category");
    setValue(select, "transport");
    setValue(select, EDIT_CATEGORIES);
    expect(onEditCategories).toHaveBeenCalledTimes(1);
    expect(select.value).toBe("transport");
  });

  describe("note suggestions", () => {
    const SUGGESTIONS = {
      coffee: { note: "Coffee", categoryId: "transport", count: 3, lastDate: "2026-11-01" },
      "cola refund": {
        note: "Cola refund",
        categoryId: "food",
        kind: "credit" as const,
        count: 1,
        lastDate: "2026-11-01",
      },
      cocoa: { note: "Cocoa", categoryId: "old", count: 1, lastDate: "2026-11-01" },
    };

    const note = () => field("Note") as HTMLInputElement;
    const typeNote = (value: string) => {
      const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!;
      act(() => {
        descriptor.set?.call(note(), value);
        note().dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    // The list floats on a Popover, portalled outside the form.
    const shown = () =>
      Array.from(document.querySelectorAll(".NoteInput__note")).map((o) => o.textContent);
    const key = (k: string) =>
      act(() => {
        note().dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
      });

    it("lists past notes as you type, with their category", () => {
      render({ noteSuggestions: SUGGESTIONS });
      expect(shown()).toEqual([]);
      typeNote("co");
      expect(shown()).toEqual(["Coffee", "Cocoa"]);
      expect(document.querySelector(".NoteInput__category")?.textContent).toBe("Transport");
    });

    it("picking a note sets it and its category, but not the amount", () => {
      const onUsed = vi.fn();
      render({ noteSuggestions: SUGGESTIONS, onNoteSuggestionUsed: onUsed });
      typeNote("cof");
      const option = document.querySelector<HTMLElement>(".NoteInput__option")!;
      act(() => option.click());
      expect(note().value).toBe("Coffee");
      expect(field("Category").value).toBe("transport");
      expect(field("Amount").value).toBe("");
      expect(shown()).toEqual([]);
      expect(onUsed).toHaveBeenCalledTimes(1);
    });

    it("keeps the category when the note's is archived", () => {
      render({ noteSuggestions: SUGGESTIONS });
      typeNote("coc");
      key("ArrowDown");
      key("Enter");
      expect(note().value).toBe("Cocoa");
      expect(field("Category").value).toBe("food");
    });

    it("Enter adds the entry as typed until a row is highlighted", async () => {
      const onSubmit = render({ noteSuggestions: SUGGESTIONS });
      setValue(field("Amount"), "5");
      typeNote("co");
      await act(async () => {
        note().form!.requestSubmit();
      });
      expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ note: "co" }));
    });

    it("Escape closes the list and keeps the text", () => {
      render({ noteSuggestions: SUGGESTIONS });
      typeNote("co");
      key("Escape");
      expect(shown()).toEqual([]);
      expect(note().value).toBe("co");
    });

    it("offers money-in notes only for money in", () => {
      render({ noteSuggestions: SUGGESTIONS });
      typeNote("col");
      expect(shown()).toEqual([]);
      act(() => moneyIn().click());
      typeNote("cola");
      expect(shown()).toEqual(["Cola refund"]);
    });

    it("leaves the edit form's note a plain field", () => {
      act(() =>
        root.render(
          <EntryForm
            mode="edit"
            categories={CATEGORIES}
            initial={INITIAL}
            isSaving={false}
            onSubmit={async () => {}}
            noteSuggestions={SUGGESTIONS}
          />,
        ),
      );
      expect(note().getAttribute("role")).toBeNull();
    });
  });
});

describe("EntryForm close button", () => {
  it("only shows the close control when the form can be cancelled", () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    const onCancel = vi.fn();
    const props = {
      categories: CATEGORIES,
      initial: INITIAL,
      isSaving: false,
      onSubmit: async () => {},
    };
    act(() => root.render(<EntryForm mode="add" {...props} />));
    expect(container.querySelector('[title="Close"]')).toBeNull();
    act(() => root.render(<EntryForm mode="edit" {...props} onCancel={onCancel} />));
    act(() => (container.querySelector('[title="Close"]') as HTMLButtonElement).click());
    expect(onCancel).toHaveBeenCalled();
    act(() => root.unmount());
  });
});

describe("EntryForm on phones", () => {
  let container: HTMLDivElement;
  let root: Root;
  const props = {
    categories: CATEGORIES,
    initial: INITIAL,
    isSaving: false,
    onSubmit: async () => {},
  };

  beforeEach(() => {
    localStorage.clear();
    // A phone: the fold query matches.
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(max-width: 600px)",
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  const bar = () => container.querySelector<HTMLButtonElement>(".EntryForm__bar");

  it("folds the add form into a bar with the date and currency it will use", () => {
    act(() => root.render(<EntryForm mode="add" {...props} />));
    expect(container.querySelector("form")).toBeNull();
    expect(bar()!.textContent).toContain("[+] add entry");
    expect(bar()!.textContent).toContain("Sun 8 Nov · JPY");
  });

  it("opens from the bar on the amount and folds back with [-]", () => {
    act(() => root.render(<EntryForm mode="add" {...props} />));
    act(() => bar()!.click());
    expect(container.querySelector("form")).not.toBeNull();
    expect(document.activeElement).toBe(container.querySelector(".Amount__input"));

    act(() =>
      container.querySelector<HTMLButtonElement>('[aria-label="Close entry form"]')!.click(),
    );
    expect(bar()).not.toBeNull();
  });

  it("starts closed on every visit, even if left open last time", () => {
    act(() => root.render(<EntryForm mode="add" {...props} />));
    act(() => bar()!.click());
    act(() => root.unmount());
    root = createRoot(container);
    act(() => root.render(<EntryForm mode="add" {...props} />));
    expect(container.querySelector("form")).toBeNull();
    expect(bar()).not.toBeNull();
  });

  it("never folds an entry being edited", () => {
    act(() => root.render(<EntryForm mode="edit" {...props} onCancel={() => {}} />));
    expect(bar()).toBeNull();
    expect(container.querySelector("form")).not.toBeNull();
  });
});
