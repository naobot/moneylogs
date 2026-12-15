import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { LedgerSummary } from "@/features/ledger/components/LedgerSummary";
import { Ledger, LedgerCategory, LedgerEntry } from "@/types/ledger";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ledgerWith = (categories: LedgerCategory[]) =>
  ({
    id: "l1",
    title: "Money",
    max_participants: 1,
    members: [],
    memberUids: ["u1"],
    categories,
    defaultCurrency: "JPY",
  }) as unknown as Ledger;

const ENTRIES = [
  {
    id: "e1",
    amount: 1000,
    currency: "JPY",
    categoryId: "food",
    date: "2026-11-03",
    authorUid: "u1",
  },
] as unknown as LedgerEntry[];

describe("LedgerSummary", () => {
  let container: HTMLDivElement;
  let root: Root;
  let onEditBudget: ReturnType<typeof vi.fn<() => void>>;

  beforeEach(() => {
    localStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    onEditBudget = vi.fn<() => void>();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (categories: LedgerCategory[]) =>
    act(() =>
      root.render(
        <MemoryRouter>
          <LedgerSummary
            ledger={ledgerWith(categories)}
            month="2026-11"
            today="2026-11-15"
            entries={ENTRIES}
            isLoading={false}
            periodNav={null}
            buddy={null}
            aside={null}
            onEditBudget={onEditBudget}
          />
        </MemoryRouter>,
      ),
    );
  const buttons = () => Array.from(container.querySelectorAll("button"));

  it("invites setting a budget when there is none", () => {
    render([{ id: "food", name: "Food", order: 0 }]);
    const cta = buttons().find((b) => b.textContent === "set budget")!;
    act(() => cta.click());
    expect(onEditBudget).toHaveBeenCalled();
  });

  it("shows budget progress, which opens the budgets editor", () => {
    render([{ id: "food", name: "Food", order: 0, budget: { JPY: 4000 } }]);
    expect(container.textContent).not.toContain("set budget");
    const status = buttons().find((b) => b.textContent?.includes("budget"))!;
    expect(status.textContent).toMatch(/25%.*4,000 JPY budget/);
    // The current month counts down the days left, today included.
    expect(container.textContent).toContain("16 days left");
    act(() => status.click());
    expect(onEditBudget).toHaveBeenCalled();
  });

  it("says over budget once, with by how much", () => {
    render([{ id: "food", name: "Food", order: 0, budget: { JPY: 500 } }]);
    const text = container.textContent ?? "";
    expect(text.match(/over budget/g)).toHaveLength(1);
    expect(text).toMatch(/over budget by .*500/);
    expect(container.querySelector(".LedgerSummary__share")).toBeNull();
  });

  it("splits the budget meter by category", () => {
    render([{ id: "food", name: "Food", order: 0, budget: { JPY: 4000 } }]);
    const segments = container.querySelectorAll(".Meter__segment");
    expect(segments).toHaveLength(1);
    expect(segments[0].getAttribute("aria-label")).toMatch(/^Food: 100%/);
  });

  it("folds the breakdown behind [+] on phones", () => {
    render([{ id: "food", name: "Food", order: 0 }]);
    const toggle = container.querySelector<HTMLButtonElement>(".Disclosure__toggle")!;
    expect(toggle.textContent).toContain("[+] breakdown");
    expect(container.querySelector(".Breakdown__line")).toBeNull();
    act(() => toggle.click());
    const line = container.querySelector(".Breakdown__line")!;
    expect(line.textContent).toBe("Food100%");
  });
});
