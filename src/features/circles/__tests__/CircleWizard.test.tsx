import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import type { Ledger } from "@/types/ledger";

vi.mock("@/config/firebase-config", () => ({
  auth: {},
  db: {},
  storage: {},
  functions: {},
  analytics: null,
}));
// December's food spending, the month before the goal: the baseline a percentage uses.
vi.mock("@/hooks/useLedgerMonths", () => ({
  useLedgerMonths: ({ ledgerId }: { ledgerId?: string }) => ({
    isSuccess: !!ledgerId,
    isError: false,
    isLoading: false,
    data: [],
    byMonth: ledgerId
      ? { "2026-12": { month: "2026-12", byCategory: { food: { JPY: 20000 } } } }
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

vi.mock("@/features/invites/FriendPicker", () => ({
  default: ({ onChange }: { onChange: (ids: string[]) => void }) => (
    <button type="button" onClick={() => onChange(["mika", "sam"])}>
      pick friends
    </button>
  ),
}));
vi.mock("@/components/Avatar", () => ({ default: () => null }));

import { CircleWizard, CircleWizardResult } from "@/features/circles/CircleWizard";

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

const jan = { kind: "month" as const, start: "2027-01-01", end: "2027-01-31" };

const render = (join?: boolean) => {
  const onSave = vi.fn<(r: CircleWizardResult) => void>();
  act(() =>
    root.render(
      <CircleWizard
        ledgers={[ledger("l1", "personal")]}
        today={TODAY}
        me={{ name: "Alice" }}
        join={
          join ? { title: "january, gently", period: jan, rhythm: "weekly", weekday: 7 } : undefined
        }
        onCancel={() => {}}
        onSave={onSave}
      />,
    ),
  );
  return onSave;
};

/** The goal's own steps, as one "goal" square: a Food limit of 30,000 JPY. */
const fillGoal = () => {
  expect(current()).toBe("goal");
  expect(container.textContent).toContain("the circle's");
  click(button("categories"));
  click([...container.querySelectorAll<HTMLInputElement>(".Check input")][0]);
  click(main());
  // No "when": the days are the circle's.
  expect(current()).toBe("goal");
  click(button("an amount"));
  type(input("spend under"), "30,000");
  click(main());
};

describe("CircleWizard", () => {
  it("starts a circle: name and days, rhythm, friends, goal, label, check", () => {
    const onSave = render();
    expect(steps()).toEqual(["circle", "rhythm", "friends", "goal", "shown", "check"]);
    type(input("a name"), "january, gently");
    click(button("next month"));
    click(main());

    click(button("once a week"));
    click(button("sun"));
    click(main());

    click(button("pick friends"));
    click(main());

    fillGoal();

    expect(current()).toBe("shown");
    expect(main().disabled).toBe(true);
    type(input("a label"), "  less   eating out ");
    expect(container.textContent).toContain("Alice · less eating out");
    expect(container.textContent).toContain("never");
    click(main());

    expect(current()).toBe("check");
    expect(main().textContent?.toLowerCase()).toContain("invite 2");
    click(main());
    expect(onSave).toHaveBeenCalledWith({
      title: "january, gently",
      period: jan,
      rhythm: "weekly",
      weekday: 7,
      friendIds: ["mika", "sam"],
      goal: {
        ledgerId: "l1",
        scope: { kind: "categories", categoryIds: ["food"] },
        currency: "JPY",
        target: { kind: "amount", amount: 30000 },
      },
      label: "less eating out",
    });
  });

  it("comes back to the goal on its last step, keeping what was picked", () => {
    render();
    type(input("a name"), "january");
    click(button("next month"));
    click(main());
    click(button("every day"));
    click(main());
    click(main());
    fillGoal();
    // Back from "shown" lands on the goal's limit, still filled in.
    click(container.querySelector<HTMLButtonElement>(".Wizard__actions .Button--secondary")!);
    expect(current()).toBe("goal");
    expect(input("spend under").value).toBe("30000");
  });

  it("joins with a goal and a label, the circle's days fixed", () => {
    const onSave = render(true);
    expect(steps()).toEqual(["goal", "shown", "check"]);
    fillGoal();
    type(input("a label"), "groceries, mostly");
    click(main());
    expect(container.textContent).toContain("sundays");
    expect(main().textContent?.toLowerCase()).toBe("join");
    click(main());
    expect(onSave.mock.calls[0][0]).toMatchObject({
      title: "january, gently",
      period: jan,
      friendIds: [],
      label: "groceries, mostly",
    });
  });
});
