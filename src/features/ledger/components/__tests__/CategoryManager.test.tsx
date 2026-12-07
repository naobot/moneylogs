import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import CategoryManager from "@/features/ledger/components/CategoryManager";
import { ToastProvider } from "@/contexts/ToastContext";
import { LedgerCategory } from "@/types/ledger";
import { CategoryOp } from "@/utils/ledgerCategories";
import { TotalOp } from "@/utils/monthlyBudget";
import { choose, optionsOf } from "@/test/select";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The palette is lazy-loaded third-party UI: a stub with two emoji to pick.
vi.mock("@/components/EmojiPickerPanel", () => ({
  default: ({ onSelect }: { onSelect: (emoji: string) => void }) => (
    <div className="EmojiPickerStub">
      {["🍙", "🍜"].map((e) => (
        <button key={e} type="button" onClick={() => onSelect(e)}>
          {e}
        </button>
      ))}
    </div>
  ),
}));

const CATEGORIES: LedgerCategory[] = [
  { id: "food", name: "Food", order: 0, budget: { JPY: 30000 } },
  { id: "transport", name: "Transport", order: 1 },
  { id: "old", name: "Old", order: 2, archived: true },
];

describe("CategoryManager", () => {
  let container: HTMLDivElement;
  let root: Root;
  let onSave: ReturnType<
    typeof vi.fn<(ops: CategoryOp[], totalOps: TotalOp[]) => Promise<unknown>>
  >;
  let checkInUse: ReturnType<typeof vi.fn<(categoryId: string) => Promise<boolean>>>;
  let onClose: ReturnType<typeof vi.fn<() => void>>;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    onSave = vi.fn<(ops: CategoryOp[], totalOps: TotalOp[]) => Promise<unknown>>(async () => {});
    checkInUse = vi.fn<(categoryId: string) => Promise<boolean>>(async () => false);
    onClose = vi.fn<() => void>();
    act(() =>
      root.render(
        <ToastProvider>
          <CategoryManager
            isOpen
            categories={CATEGORIES}
            defaultCurrency="JPY"
            onClose={onClose}
            onSave={onSave}
            checkInUse={checkInUse}
          />
        </ToastProvider>,
      ),
    );
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.innerHTML = "";
  });

  /** The open category's "fixed cost" switch. */
  const fixedSwitch = () =>
    document.querySelector<HTMLButtonElement>('.CategoryDetail [role="switch"]');
  // The modal is portalled, so query the whole document.
  const byLabel = (label: string) =>
    document.querySelector(`[aria-label="${label}"]`) as HTMLButtonElement | HTMLInputElement;
  const button = (text: string) =>
    Array.from(document.querySelectorAll("button")).find((b) => b.textContent === text)!;
  const names = (list: string) =>
    Array.from(document.querySelectorAll(`[aria-label="${list}"] .CategoryManager__nameText`)).map(
      (el) => el.textContent,
    );
  const activeNames = () => names("Active categories");
  /** Taps a category's row (narrow layout: opens its detail). */
  const open = (name: string) =>
    act(() =>
      Array.from(document.querySelectorAll<HTMLButtonElement>(".CategoryManager__select"))
        .find((b) => b.querySelector(".CategoryManager__nameText")?.textContent === name)!
        .click(),
    );
  const back = () => act(() => byLabel("Back to categories").click());
  /** Archives via the detail's button and its confirmation. */
  const archive = (name: string) => {
    act(() => byLabel(`Archive ${name}`).click());
    expect(document.body.textContent).toContain("Past entries keep it");
    act(() => button("archive").click());
  };
  const type = (el: HTMLInputElement, value: string) => {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!;
    act(() => {
      descriptor.set?.call(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  const submit = (el: HTMLElement) =>
    act(() => {
      el.closest("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
  // Lets queued saves run.
  const settle = () => act(async () => {});
  const saved = () => onSave.mock.calls.map(([ops]) => ops);

  it("only offers the sublog line when given a handler", () => {
    expect(document.body.textContent).not.toContain("Make it a sublog");
  });

  it("closes the window, then opens the sublog intro, from the sublog line", () => {
    const onSublogHelp = vi.fn();
    act(() =>
      root.render(
        <ToastProvider>
          <CategoryManager
            isOpen
            categories={CATEGORIES}
            defaultCurrency="JPY"
            onClose={onClose}
            onSave={onSave}
            checkInUse={checkInUse}
            onSublogHelp={onSublogHelp}
          />
        </ToastProvider>,
      ),
    );
    act(() => button("Make it a sublog").click());
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSublogHelp).toHaveBeenCalledTimes(1);
  });

  it("has no Save or Cancel, just Done", () => {
    expect(activeNames()).toEqual(["Food", "Transport"]);
    expect(button("Save")).toBeUndefined();
    expect(button("Cancel")).toBeUndefined();
    act(() => button("Done").click());
    expect(onClose).toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("shows fixed and budget status on each row, without opening it", () => {
    const row = document.querySelector('[aria-label="Active categories"] li')!;
    expect(row.querySelector(".CategoryManager__cell")?.textContent).toBe("budget: 30,000 JPY");
    expect(names("Archived categories")).toEqual(["Old"]);
  });

  it("on narrow screens, opens a category's detail from its row and goes back", () => {
    expect(byLabel("Rename Food")).toBeNull();
    open("Food");
    expect(byLabel("Rename Food")).not.toBeNull();
    expect(byLabel("Active categories")).toBeNull();
    // Explanations are written out, not hidden in hover tips.
    expect(document.body.textContent).toContain("the buddy won't fuss over them");
    expect(document.querySelector('[role="tooltip"]')).toBeNull();
    back();
    expect(activeNames()).toEqual(["Food", "Transport"]);
  });

  it("saves each add and rename as it's made, and opens a new category", async () => {
    type(byLabel("New category name") as HTMLInputElement, "Coffee");
    submit(byLabel("New category name"));
    // The new category opens, so its settings are right there.
    expect((byLabel("Rename Coffee") as HTMLInputElement).value).toBe("Coffee");
    back();
    expect(activeNames()).toEqual(["Food", "Transport", "Coffee"]);

    open("Food");
    const rename = byLabel("Rename Food") as HTMLInputElement;
    type(rename, "Eating out");
    submit(rename);
    back();
    // Shown straight away, before the writes finish.
    expect(activeNames()).toEqual(["Eating out", "Transport", "Coffee"]);

    await settle();
    expect(saved()).toEqual([
      [{ type: "add", id: "coffee", name: "Coffee", fixed: false }],
      [{ type: "rename", id: "food", name: "Eating out" }],
    ]);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("guesses fixed from a new category's name", async () => {
    type(byLabel("New category name") as HTMLInputElement, "Rent");
    submit(byLabel("New category name"));
    expect(fixedSwitch()!.getAttribute("aria-checked")).toBe("true");
    await settle();
    expect(saved()).toEqual([[{ type: "add", id: "rent", name: "Rent", fixed: true }]]);
  });

  it("writes edits in order, one after another", async () => {
    let finishFirst!: () => void;
    onSave.mockImplementationOnce(() => new Promise<void>((resolve) => (finishFirst = resolve)));
    open("Transport");
    archive("Transport");
    back();
    open("Food");
    act(() => fixedSwitch()!.click());
    expect(fixedSwitch()!.getAttribute("aria-checked")).toBe("true");
    await settle();
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain("saving automatically...");

    await act(async () => finishFirst());
    expect(saved()).toEqual([
      [{ type: "archive", id: "transport" }],
      [{ type: "setFixed", id: "food", fixed: true }],
    ]);
    expect(document.body.textContent).not.toContain("saving automatically...");
  });

  it("picks an emoji from the palette beside the name, and removes it", async () => {
    open("Food");
    const choice = () =>
      document.querySelector<HTMLButtonElement>('[aria-label^="Emoji for Food"]')!;
    // No emoji yet: the smiley, left of the name field.
    expect(choice().getAttribute("aria-label")).toBe("Emoji for Food: none");
    expect(choice().nextElementSibling?.classList.contains("CategoryDetail__nameField")).toBe(true);
    act(() => choice().click());
    expect(choice().getAttribute("aria-expanded")).toBe("true");
    expect(button("remove")).toBeUndefined();
    await act(async () => {}); // the lazy palette
    act(() => button("🍙").click());
    await settle();
    expect(document.querySelector(".EmojiPickerStub")).toBeNull();
    expect(choice().getAttribute("aria-label")).toBe("Emoji for Food: 🍙");
    back();
    expect(document.querySelector(".CategoryManager__emoji")?.textContent).toContain("🍙");
    open("Food");
    act(() => choice().click());
    await act(async () => {});
    act(() => button("remove").click());
    await settle();
    expect(saved()).toEqual([
      [{ type: "setEmoji", id: "food", emoji: "🍙" }],
      [{ type: "setEmoji", id: "food", emoji: null }],
    ]);
  });

  it("closes the palette on Escape, leaving the window open", async () => {
    open("Food");
    const choice = document.querySelector<HTMLButtonElement>('[aria-label^="Emoji for Food"]')!;
    act(() => choice.click());
    await act(async () => {});
    act(() => {
      document
        .querySelector(".EmojiPickerStub button")!
        .dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(document.querySelector(".EmojiPickerStub")).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(byLabel("Rename Food")).not.toBeNull();
  });

  it("explains and blocks duplicate names", () => {
    type(byLabel("New category name") as HTMLInputElement, "food");
    expect(document.body.textContent).toContain('"Food" already exists');
    expect(button("add").disabled).toBe(true);
  });

  it("archives (after confirming) and restores, but never the last active category", async () => {
    open("Transport");
    act(() => byLabel("Archive Transport").click());
    // Back changes nothing.
    act(() => button("back").click());
    expect(onSave).not.toHaveBeenCalled();
    archive("Transport");
    // Still open, now as an archived category.
    expect(byLabel("Restore Transport")).not.toBeNull();
    back();
    expect(activeNames()).toEqual(["Food"]);

    open("Food");
    expect(byLabel("Archive Food").disabled).toBe(true);
    expect(byLabel("Delete Food").disabled).toBe(true);
    expect(document.body.textContent).toContain("has to stay");
    back();

    open("Old");
    act(() => byLabel("Restore Old").click());
    back();
    expect(activeNames()).toEqual(["Food", "Old"]);

    await settle();
    expect(saved()).toEqual([
      [{ type: "archive", id: "transport" }],
      [{ type: "unarchive", id: "old" }],
    ]);
  });

  it("leaves the whole window from the confirmation's ×; its back returns to the category", () => {
    open("Food");
    act(() => byLabel("Archive Food").click());
    act(() => button("back").click());
    expect(document.querySelector(".CategoryDetail")).not.toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    act(() => byLabel("Archive Food").click());
    act(() => document.querySelector<HTMLButtonElement>(".Modal__button--close")!.click());
    expect(onClose).toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("deletes an unused active category after confirming", async () => {
    open("Transport");
    await act(async () => byLabel("Delete Transport").click());
    expect(checkInUse).toHaveBeenCalledWith("transport");
    expect(document.body.textContent).toContain("can't be undone");
    expect(onSave).not.toHaveBeenCalled();

    act(() => button("back").click());
    await act(async () => byLabel("Delete Transport").click());
    act(() => button("delete").click());
    // Back to the list, without it.
    expect(activeNames()).toEqual(["Food"]);

    await settle();
    expect(saved()).toEqual([[{ type: "delete", id: "transport" }]]);
  });

  it("offers archiving instead when entries use the category", async () => {
    checkInUse.mockResolvedValueOnce(true);
    open("Transport");
    await act(async () => byLabel("Delete Transport").click());
    expect(document.body.textContent).toContain("Some entries use Transport");
    expect(button("delete")).toBeUndefined();

    act(() => button("archive instead").click());
    await settle();
    expect(saved()).toEqual([[{ type: "archive", id: "transport" }]]);
  });

  it("explains when it couldn't check whether a category is in use", async () => {
    checkInUse.mockRejectedValueOnce(new Error("offline"));
    open("Old");
    await act(async () => byLabel("Delete Old").click());
    expect(document.body.textContent).toContain("Couldn't check whether this category is in use");
    expect(onSave).not.toHaveBeenCalled();
    await act(async () => button("try again").click());
    expect(document.body.textContent).toContain("Delete Old?");
  });

  it("reorders by drag handle only: every active row has one, no up/down buttons", () => {
    expect(byLabel("Reorder Food")).not.toBeNull();
    expect(byLabel("Reorder Transport")).not.toBeNull();
    expect(byLabel("Move Food up")).toBeNull();
  });

  it("removes a budget with one tap", async () => {
    open("Food");
    expect((byLabel("Food budget in JPY") as HTMLInputElement).value).toBe("30000");
    act(() => byLabel("Remove Food budget in JPY").click());
    expect(byLabel("Food budget in JPY")).toBeNull();
    expect(document.body.textContent).toContain("no budget");
    await settle();
    expect(saved()).toEqual([[{ type: "setBudget", id: "food", currency: "JPY", amount: null }]]);
  });

  it("saves a budget when its field is left, with no separate set step", async () => {
    open("Transport");
    const field = byLabel("Monthly budget for Transport") as HTMLInputElement;
    act(() => field.focus());
    type(field, "5,000");
    await settle();
    expect(onSave).not.toHaveBeenCalled();

    act(() => field.blur());
    await settle();
    expect(saved()).toEqual([
      [{ type: "setBudget", id: "transport", currency: "JPY", amount: 5000 }],
    ]);
    // Now listed as a budget of its own, with a way to remove it.
    expect(byLabel("Remove Transport budget in JPY")).not.toBeNull();
    back();
    expect(document.body.textContent).toContain("budget: 5,000 JPY");
  });

  it("adds a budget in a second currency, keeping the first", async () => {
    open("Food");
    // Tucked away until asked for.
    expect(byLabel("Budget currency for Food")).toBeNull();
    act(() => button("[+ mixed currency budget]").click());
    const picker = byLabel("Budget currency for Food") as unknown as HTMLButtonElement;
    // JPY already has a budget, so it isn't offered again.
    expect(optionsOf(picker).map((o) => o.value)).not.toContain("JPY");
    choose(picker, "CAD");
    const field = byLabel("Monthly budget for Food in another currency") as HTMLInputElement;
    act(() => field.focus());
    type(field, "200");
    act(() => field.blur());
    await settle();
    expect(saved()).toEqual([[{ type: "setBudget", id: "food", currency: "CAD", amount: 200 }]]);
    expect(byLabel("Food budget in JPY")).not.toBeNull();
    expect(byLabel("Food budget in CAD")).not.toBeNull();
  });

  it("on Done, reopens a category on the hidden other-currency budget it can't save", async () => {
    open("Food");
    act(() => button("[+ mixed currency budget]").click());
    const picker = byLabel("Budget currency for Food") as unknown as HTMLButtonElement;
    choose(picker, "CAD");
    type(byLabel("Monthly budget for Food in another currency") as HTMLInputElement, "0");
    back(); // the detail remounts later with its drawer state gone
    act(() => button("Done").click());
    await act(async () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
    expect(onClose).not.toHaveBeenCalled();
    const field = byLabel("Monthly budget for Food in another currency") as HTMLInputElement;
    expect(field.value).toBe("0");
    expect((byLabel("Budget currency for Food") as unknown as HTMLButtonElement).value).toBe("CAD");
    expect(document.activeElement).toBe(field);
  });

  it("discards an other-currency budget being typed when its drawer is collapsed", async () => {
    open("Food");
    act(() => button("[+ mixed currency budget]").click());
    type(byLabel("Monthly budget for Food in another currency") as HTMLInputElement, "0");
    act(() => button("[− mixed currency budget]").click());
    expect(byLabel("Monthly budget for Food in another currency")).toBeNull();
    act(() => button("Done").click());
    await settle();
    expect(onClose).toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("saves a budget still being typed when Done is pressed", async () => {
    open("Transport");
    type(byLabel("Monthly budget for Transport") as HTMLInputElement, "500");
    act(() => button("Done").click());
    await settle();
    expect(saved()).toEqual([
      [{ type: "setBudget", id: "transport", currency: "JPY", amount: 500 }],
    ]);
    expect(onClose).toHaveBeenCalled();
  });

  it("offers back beside Done while a category is open on phones", () => {
    expect(button("back")).toBeUndefined();
    open("Transport");
    act(() => button("back").click());
    expect(activeNames()).toEqual(["Food", "Transport"]);
    expect(button("back")).toBeUndefined();
  });

  it("says it's saving only while a write is in flight", async () => {
    const status = () => document.querySelector(".CategoryManager__status")!.textContent;
    expect(status()).toBe("");
    let finish!: () => void;
    onSave.mockImplementationOnce(() => new Promise<void>((resolve) => (finish = resolve)));
    open("Transport");
    type(byLabel("Monthly budget for Transport") as HTMLInputElement, "500");
    back();
    expect(status()).toContain("saving automatically");
    await settle(); // the queued write starts
    await act(async () => finish());
    await settle();
    expect(status()).toBe("");
  });

  it("stays open on Done with a budget it can't save, back on its category", async () => {
    open("Transport");
    type(byLabel("Monthly budget for Transport") as HTMLInputElement, "abc");
    back();
    act(() => button("Done").click());
    await settle();
    expect(onClose).not.toHaveBeenCalled();
    expect((byLabel("Monthly budget for Transport") as HTMLInputElement).value).toBe("abc");
    await act(async () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
    expect(document.activeElement).toBe(byLabel("Monthly budget for Transport"));
  });

  it("undoes an edit that fails to save, with an error", async () => {
    onSave.mockRejectedValueOnce(new Error("offline"));
    open("Transport");
    archive("Transport");
    await settle();
    expect(document.body.textContent).toContain("Couldn't save that change");
    back();
    expect(activeNames()).toEqual(["Food", "Transport"]);
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("CategoryManager on wide screens", () => {
  const original = window.matchMedia;
  let root: Root;

  beforeEach(() => {
    window.matchMedia = vi.fn(
      (query: string) =>
        ({
          matches: query.includes("min-width"),
          addEventListener: () => {},
          removeEventListener: () => {},
        }) as unknown as MediaQueryList,
    );
    const container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() =>
      root.render(
        <ToastProvider>
          <CategoryManager
            isOpen
            categories={CATEGORIES}
            defaultCurrency="JPY"
            onClose={() => {}}
            onSave={async () => {}}
            checkInUse={async () => false}
          />
        </ToastProvider>,
      ),
    );
  });

  afterEach(() => {
    act(() => root.unmount());
    window.matchMedia = original;
    document.body.innerHTML = "";
  });

  const selectedName = () =>
    document.querySelector('[aria-current="true"] .CategoryManager__nameText')?.textContent;

  it("shows the list and the first category's detail side by side", () => {
    expect(document.querySelector('[aria-label="Active categories"]')).not.toBeNull();
    expect(document.querySelector('[aria-label="Rename Food"]')).not.toBeNull();
    expect(document.querySelector('[aria-label="Back to categories"]')).toBeNull();
    expect(selectedName()).toBe("Food");
  });

  it("switches the detail to the tapped row", () => {
    act(() =>
      Array.from(document.querySelectorAll<HTMLButtonElement>(".CategoryManager__select"))
        .find((b) => b.textContent?.includes("Transport"))!
        .click(),
    );
    expect(document.querySelector('[aria-label="Rename Transport"]')).not.toBeNull();
    expect(selectedName()).toBe("Transport");
  });
});

describe("CategoryManager as the budget editor", () => {
  let container: HTMLDivElement;
  let root: Root;
  const render = (props: Partial<Parameters<typeof CategoryManager>[0]> = {}) =>
    act(() =>
      root.render(
        <ToastProvider>
          <CategoryManager
            isOpen
            categories={CATEGORIES}
            defaultCurrency="JPY"
            onClose={() => {}}
            onSave={async () => {}}
            checkInUse={async () => false}
            {...props}
          />
        </ToastProvider>,
      ),
    );
  const rows = () =>
    Array.from(
      document.querySelectorAll('[aria-label="Active categories"] .CategoryManager__select'),
    ).map((b) => b.textContent);

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.innerHTML = "";
  });

  const onSave = vi.fn<(ops: CategoryOp[], totalOps: TotalOp[]) => Promise<unknown>>();
  const totalField = (currency = "JPY") =>
    document.querySelector<HTMLInputElement>(`[aria-label="monthly total in ${currency}"]`)!;
  const type = (el: HTMLInputElement, value: string) => {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!;
    act(() => {
      descriptor.set?.call(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  const leave = (el: HTMLElement) => {
    act(() => {
      el.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    });
  };
  const status = () => document.querySelector(".BudgetTotal [role=status]")?.textContent ?? "";
  const settle = () => act(async () => {});
  const totalOps = () => onSave.mock.calls.map(([, ops]) => ops);

  beforeEach(() => {
    onSave.mockReset();
    onSave.mockResolvedValue(undefined);
  });

  it("edits the monthly total above the list, saving when the field is left", async () => {
    render({ onSave });
    expect(totalField().value).toBe("");
    expect(status()).toContain("what your category budgets add up to");
    type(totalField(), "100,000");
    expect(status()).toContain("30,000 JPY is set aside in category budgets, leaving 70,000 JPY");
    expect(onSave).not.toHaveBeenCalled();
    leave(totalField());
    await settle();
    expect(totalOps()).toEqual([[{ currency: "JPY", amount: 100000 }]]);
  });

  it("removes the total with its ×", async () => {
    render({ onSave, totals: { JPY: 200000 } });
    expect(totalField().value).toBe("200000");
    act(() =>
      document
        .querySelector<HTMLButtonElement>('[aria-label="remove the JPY monthly total"]')!
        .click(),
    );
    await settle();
    expect(totalOps()).toEqual([[{ currency: "JPY", amount: null }]]);
  });

  it("warns when the category budgets go past the total", () => {
    render({ totals: { JPY: 20000 } });
    expect(status()).toContain("10,000 JPY more than this");
  });

  it("keeps an invalid total typed, unsaved, with its error", async () => {
    render({ onSave, totals: { JPY: 200000 } });
    type(totalField(), "abc");
    leave(totalField());
    await settle();
    expect(onSave).not.toHaveBeenCalled();
    expect(totalField().value).toBe("abc");
    expect(document.querySelector(".BudgetTotal .BudgetField__error")).not.toBeNull();
  });

  it("saves a total still being typed when Done is pressed", async () => {
    render({ onSave });
    type(totalField(), "5000");
    act(() =>
      Array.from(document.querySelectorAll("button"))
        .find((b) => b.textContent === "Done")!
        .click(),
    );
    await settle();
    expect(totalOps()).toEqual([[{ currency: "JPY", amount: 5000 }]]);
  });

  it("sets a first total in another currency from its picker", async () => {
    render({ onSave });
    const picker = document.querySelector<HTMLButtonElement>(
      '[aria-label="monthly total currency"]',
    )!;
    choose(picker, "CAD");
    type(totalField("CAD"), "3000");
    leave(totalField("CAD"));
    await settle();
    expect(totalOps()).toEqual([[{ currency: "CAD", amount: 3000 }]]);
  });

  it("doesn't save a typed total in the old currency while switching to another", async () => {
    render({ onSave });
    const picker = () =>
      document.querySelector<HTMLButtonElement>('[aria-label="monthly total currency"]')!;
    type(totalField(), "3000");
    // Keyboard: tab from the amount to its picker.
    act(() => {
      totalField().dispatchEvent(
        new FocusEvent("focusout", { bubbles: true, relatedTarget: picker() }),
      );
    });
    // Pointer (Safari: the blur names no target): the press comes first.
    act(() => {
      picker().dispatchEvent(new Event("pointerdown", { bubbles: true }));
    });
    leave(totalField());
    await settle();
    expect(onSave).not.toHaveBeenCalled();
    choose(picker(), "CAD");
    expect(totalField("CAD").value).toBe("3000");
    leave(picker());
    await settle();
    expect(totalOps()).toEqual([[{ currency: "CAD", amount: 3000 }]]);
  });

  it("adds a total in a second currency, keeping the first", () => {
    render({ totals: { JPY: 200000 } });
    expect(document.querySelector('[aria-label="monthly total currency"]')).toBeNull();
    act(() =>
      Array.from(document.querySelectorAll("button"))
        .find((b) => b.textContent === "[+ another currency]")!
        .click(),
    );
    expect(totalField().value).toBe("200000");
    expect(document.querySelector('[aria-label="monthly total currency"]')).not.toBeNull();
  });

  it("stays open on Done with an amount it can't save, focused on it", async () => {
    const onClose = vi.fn();
    render({ onSave, onClose, totals: { JPY: 200000 } });
    type(totalField(), "0");
    act(() =>
      Array.from(document.querySelectorAll("button"))
        .find((b) => b.textContent === "Done")!
        .click(),
    );
    await act(async () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
    expect(onClose).not.toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
    expect(totalField().value).toBe("0");
    expect(document.activeElement).toBe(totalField());
  });

  it("closes on Done once nothing typed is invalid", () => {
    const onClose = vi.fn();
    render({ onClose });
    act(() =>
      Array.from(document.querySelectorAll("button"))
        .find((b) => b.textContent === "Done")!
        .click(),
    );
    expect(onClose).toHaveBeenCalled();
  });

  it("on Done, focuses an invalid total in another currency, even after its drawer is collapsed", async () => {
    const onClose = vi.fn();
    render({ onSave, onClose, totals: { JPY: 200000 } });
    const toggle = () =>
      Array.from(document.querySelectorAll("button")).find((b) =>
        /another currency/.test(b.textContent ?? ""),
      )!;
    act(() => toggle().click());
    const picker = document.querySelector<HTMLButtonElement>(
      '[aria-label="monthly total currency"]',
    )!;
    choose(picker, "CAD");
    type(totalField("CAD"), "0");
    // Text typed for a new currency keeps its field shown; Done goes to it.
    act(() =>
      Array.from(document.querySelectorAll("button"))
        .find((b) => b.textContent === "Done")!
        .click(),
    );
    await act(async () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
    expect(onClose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(totalField("CAD"));
    // Collapsing the drawer discards it; then Done closes, having saved nothing.
    act(() => toggle().click());
    expect(totalField("CAD")).toBeNull();
    act(() =>
      Array.from(document.querySelectorAll("button"))
        .find((b) => b.textContent === "Done")!
        .click(),
    );
    await settle();
    expect(onClose).toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("focuses the total when opened to set it", () => {
    render({ focusTotal: "JPY" });
    expect(document.activeElement).toBe(totalField());
  });

  it("focuses the stats currency's own total, not one listed before it", () => {
    render({ totals: { JPY: 200000, CAD: 3000 }, focusTotal: "CAD" });
    expect(document.activeElement).toBe(totalField("CAD"));
  });

  it("opens a new field in the stats currency when it has no total, and saves it there", async () => {
    render({ onSave, totals: { JPY: 200000 }, focusTotal: "CAD" });
    expect(totalField("JPY").value).toBe("200000");
    expect(document.activeElement).toBe(totalField("CAD"));
    type(totalField("CAD"), "3000");
    act(() => {
      totalField("CAD").dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );
    });
    await settle();
    expect(totalOps()).toEqual([[{ currency: "CAD", amount: 3000 }]]);
  });

  it("shows the budget and last month's spending in columns, and last month's total", () => {
    render({
      totals: { JPY: 50000 },
      lastMonth: {
        month: "2026-11",
        summary: { totals: { JPY: 31250 }, byCategory: { food: { JPY: 6400 } } },
      },
    });
    expect(rows()).toEqual([
      "Foodbudget: 30,000 JPYspent in November: 6,400 JPY›",
      "Transportbudget: –nonespent in November: –none›",
    ]);
    expect(document.querySelector(".CategoryManager__heads")?.textContent).toBe(
      "budget/monov spent",
    );
    expect(status()).toContain("Spent in November: 31,250 JPY.");
    act(() =>
      Array.from(document.querySelectorAll<HTMLButtonElement>(".CategoryManager__select"))
        .find((b) => b.textContent?.startsWith("Food"))!
        .click(),
    );
    expect(document.querySelector(".CategoryDetail")?.textContent).toContain(
      "Spent in November: 6,400 JPY.",
    );
  });

  it("says which months an edit touches when given a note, and nothing otherwise", () => {
    render({ note: "Changes apply from December on. November keeps its own budgets." });
    expect(document.querySelector(".BudgetNote")?.textContent).toBe(
      "Changes apply from December on. November keeps its own budgets.",
    );
    render({ note: null });
    expect(document.querySelector(".BudgetNote")).toBeNull();
  });
});
