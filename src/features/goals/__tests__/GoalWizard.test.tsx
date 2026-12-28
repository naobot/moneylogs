import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import type { GoalInput } from "@/types/goal";
import type { Ledger } from "@/types/ledger";

vi.mock("@/config/firebase-config", () => ({
  auth: {},
  db: {},
  storage: {},
  functions: {},
  analytics: null,
}));
// December's food spending, the month before the goal: the baseline a percentage uses.
// Some tests give the log a longer record (`months.byMonth`).
const DECEMBER = { "2026-12": { month: "2026-12", byCategory: { food: { JPY: 20000 } } } };
const months = vi.hoisted(() => ({ byMonth: {} as Record<string, unknown> }));
vi.mock("@/hooks/useLedgerMonths", () => ({
  // Only the months in the asked-for range, as the real range query on month ids.
  useLedgerMonths: ({ ledgerId, from, to }: { ledgerId?: string; from: string; to: string }) => ({
    isSuccess: true,
    isError: false,
    isLoading: false,
    data: [],
    byMonth: ledgerId
      ? Object.fromEntries(Object.entries(months.byMonth).filter(([m]) => m >= from && m <= to))
      : {},
  }),
}));
vi.mock("@/hooks/useGoals", () => ({
  useLedgerEntriesBetween: () => ({
    isSuccess: true,
    isError: false,
    isLoading: false,
    data: [
      {
        id: "e1",
        categoryId: "food",
        note: "coffee at Blue Bottle",
        amount: 650,
        currency: "JPY",
        date: "2026-12-20",
        month: "2026-12",
      },
      {
        id: "e2",
        categoryId: "food",
        note: "ramen",
        amount: 1200,
        currency: "JPY",
        date: "2026-12-21",
        month: "2026-12",
      },
    ],
  }),
}));

import { GoalWizard } from "@/features/goals/GoalWizard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TODAY = "2026-12-28";
const ledger = (id: string, title: string) =>
  ({
    id,
    title,
    defaultCurrency: "JPY",
    memberUids: ["me"],
    categories: [
      { id: "food", name: "Food", order: 0 },
      { id: "fun", name: "Fun", order: 1 },
    ],
  }) as unknown as Ledger;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  months.byMonth = DECEMBER;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const button = (text: string) =>
  [...container.querySelectorAll("button")].find((b) =>
    b.textContent
      ?.replace(/\(•\)|\( \)/, "")
      .trim()
      .toLowerCase()
      .startsWith(text),
  ) as HTMLButtonElement;
const click = (el: HTMLElement) => act(() => el.click());
/** The footer's main button: "next", "save goal". */
const main = () => container.querySelector<HTMLButtonElement>(".Wizard__actions .Button--primary")!;
const type = (el: HTMLInputElement, value: string) => {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!;
  act(() => {
    descriptor.set?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const input = (label: string) =>
  [...container.querySelectorAll("label")]
    .find((l) => l.textContent?.toLowerCase().includes(label))
    ?.closest(".Field")
    ?.querySelector("input") as HTMLInputElement;
const steps = () =>
  [...container.querySelectorAll(".Steps__name")].map((s) => s.textContent?.replace(/^\d+\. /, ""));
const current = () =>
  container
    .querySelector(".Steps__step--current .Steps__name")
    ?.textContent?.replace(/^\d+\. /, "");

const render = (ledgers: Ledger[], onSave = vi.fn<(g: GoalInput) => void>()) => {
  act(() =>
    root.render(<GoalWizard ledgers={ledgers} today={TODAY} onCancel={() => {}} onSave={onSave} />),
  );
  return onSave;
};

describe("GoalWizard", () => {
  it("shows a reference point on the limit step, whichever kind of limit", () => {
    render([ledger("l1", "personal")]);
    click(button("categories"));
    click([...container.querySelectorAll<HTMLInputElement>(".Check input")][0]);
    click(main());
    click(button("next month"));
    click(main());

    // Before a kind is picked: the month before (still running) and a year before.
    const reference = () => container.querySelector(".GoalWizard__reference")?.textContent;
    expect(reference()).toContain("december, the one before");
    expect(reference()).toContain("20,000 JPY so far");
    expect(reference()).toContain("january 2026, a year before");
    expect(reference()).toContain("nothing in JPY");

    click(button("an amount"));
    expect(reference()).toContain("20,000 JPY so far");
    type(input("spend under"), "15,000");
    expect(container.textContent).toContain(
      "Only JPY counts toward it. That's 75% of december so far.",
    );
  });

  it("next year, with only december on record: no percentage of 2026", () => {
    render([ledger("l1", "personal")]);
    click(button("categories"));
    click([...container.querySelectorAll<HTMLInputElement>(".Check input")][0]);
    click(main());
    click(button("next year"));
    click(main());
    const reference = container.querySelector(".GoalWizard__reference")?.textContent;
    expect(reference).toContain("2026, the one before");
    expect(reference).toContain("only data from december");
    // No whole month to take a pace from yet, so nothing to suggest.
    expect(container.querySelector(".GoalWizard__suggestions")).toBeNull();
    const percentage = button("a percentage");
    expect(percentage.disabled).toBe(true);
    expect(percentage.textContent).toContain("the log only has data from december: pick an amount");
  });

  it("next year, with data from october: a full year at oct–nov's pace, and suggestions", () => {
    months.byMonth = {
      "2026-10": { month: "2026-10", byCategory: { food: { JPY: 30000 } } },
      "2026-11": { month: "2026-11", byCategory: { food: { JPY: 30000 } } },
      ...DECEMBER,
    };
    const onSave = render([ledger("l1", "personal")]);
    click(button("categories"));
    click([...container.querySelectorAll<HTMLInputElement>(".Check input")][0]);
    click(main());
    click(button("next year"));
    click(main());

    const reference = container.querySelector(".GoalWizard__reference")?.textContent;
    expect(reference).toContain("80,000 JPY so far");
    // 60,000 over oct–nov's 61 days, for 365: 359,016.
    expect(reference).toContain(
      "data from october · at oct–nov's pace, about 359,000 JPY for the year",
    );
    expect(container.querySelector(".GoalWizard__suggestions")?.textContent).toContain(
      "suggested limits, from oct–nov's pace",
    );
    expect(button("a percentage").disabled).toBe(true);

    // A suggestion picks "an amount" and fills it in.
    click(button("10% less"));
    expect(input("spend under").value).toBe("323000");
    expect(container.textContent).toContain("That's 90% of oct–nov's pace.");
    click(main());
    click(main());
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ target: { kind: "amount", amount: 323000 } }),
    );
  });

  it("imported spending from before a quiet start still counts as on record", () => {
    const food = (JPY: number) => ({ byCategory: { food: { JPY } } });
    // Imported 2025, nothing in january–february 2026, then from march.
    months.byMonth = {
      "2025-06": { month: "2025-06", ...food(25000) },
      "2026-03": { month: "2026-03", ...food(30000) },
      "2026-11": { month: "2026-11", ...food(30000) },
      ...DECEMBER,
    };
    render([ledger("l1", "personal")]);
    click(button("categories"));
    click([...container.querySelectorAll<HTMLInputElement>(".Check input")][0]);
    click(main());
    click(button("next year"));
    click(main());
    expect(container.querySelector(".GoalWizard__reference")?.textContent).not.toContain(
      "data from",
    );
    expect(button("a percentage").disabled).toBe(false);

    // Without the import, 2026's record starts in march: no percentage of it.
    delete months.byMonth["2025-06"];
    render([ledger("l1", "personal")]);
    expect(container.querySelector(".GoalWizard__reference")?.textContent).toContain(
      "data from march",
    );
    expect(button("a percentage").disabled).toBe(true);
  });

  it("for the rest of a month, the reference is the last whole month", () => {
    render([ledger("l1", "personal")]);
    click(button("total"));
    click(main());
    click(button("rest of this month"));
    click(main());
    const reference = container.querySelector(".GoalWizard__reference")?.textContent;
    expect(reference).toContain("november, the last whole month");
    expect(reference).toContain("nothing in JPY");
  });

  it("skips the log step with one log, and saves an amount goal on categories", () => {
    const onSave = render([ledger("l1", "personal")]);
    expect(steps()).toEqual(["count", "when", "limit", "check"]);
    expect(main().disabled).toBe(true);

    click(button("categories"));
    expect(main().disabled).toBe(true);
    click([...container.querySelectorAll<HTMLInputElement>(".Check input")][0]);
    click(main());

    expect(current()).toBe("when");
    click(button("next month"));
    click(main());

    click(button("an amount"));
    type(input("spend under"), "30,000");
    click(main());

    expect(current()).toBe("check");
    expect(container.textContent).toContain("Food under 30,000 JPY");
    expect(main().textContent?.toLowerCase()).toContain("save goal");
    click(main());
    expect(onSave).toHaveBeenCalledWith({
      ledgerId: "l1",
      scope: { kind: "categories", categoryIds: ["food"] },
      currency: "JPY",
      period: { kind: "month", start: "2027-01-01", end: "2027-01-31" },
      target: { kind: "amount", amount: 30000 },
    });
  });

  it("asks which log when there are several", () => {
    render([ledger("l1", "personal"), ledger("l2", "kyoto trip")]);
    expect(steps()).toEqual(["log", "count", "when", "limit", "check"]);
    click(button("kyoto trip"));
    click(main());
    expect(current()).toBe("count");
  });

  it("asks what a percentage compares with, and shows the limit it makes", () => {
    const onSave = render([ledger("l1", "personal")]);
    click(button("categories"));
    click([...container.querySelectorAll<HTMLInputElement>(".Check input")][0]);
    click(main());
    click(button("next month"));
    click(main());
    click(button("a percentage"));
    click(main());

    // The sub-step stays under "limit" in the progress squares.
    expect(current()).toBe("limit");
    expect(container.textContent).toContain("Compared with");
    expect(container.textContent).toContain("20,000 JPY so far");
    expect(container.textContent).toContain("That's 16,000 JPY.");
    type(input("spend at most"), "50");
    expect(container.textContent).toContain("That's 10,000 JPY.");
    click(main());
    expect(main().textContent?.toLowerCase()).toContain("save goal");
    click(main());
    expect(onSave.mock.calls[0][0].target).toEqual({
      kind: "relative",
      percent: 50,
      baseline: "previous",
    });
  });

  it("only offers a percentage for whole months, quarters and years", () => {
    render([ledger("l1", "personal")]);
    click(button("total"));
    click(main());
    click(button("rest of this month"));
    click(main());
    expect(button("a percentage").disabled).toBe(true);
  });

  it("previews what a keyword finds", () => {
    const onSave = render([ledger("l1", "personal")]);
    click(button("keyword"));
    type(input("look for"), "coffee");
    expect(container.querySelector(".GoalWizard__found")?.textContent).toContain("1 entry since");
    expect(container.textContent).toContain("coffee at Blue Bottle 650 JPY");
    click(main());
    click(button("next month"));
    click(main());
    click(button("an amount"));
    type(input("spend under"), "5000");
    click(main());
    expect(main().textContent?.toLowerCase()).toContain("save goal");
    click(main());
    expect(onSave.mock.calls[0][0].scope).toEqual({ kind: "keyword", query: "coffee" });
  });
});
