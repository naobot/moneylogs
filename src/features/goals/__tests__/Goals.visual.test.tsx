import { describe, expect, it, vi } from "vite-plus/test";
import { act } from "react";
import type { Goal } from "@/types/goal";
import type { Ledger } from "@/types/ledger";

vi.mock("@/config/firebase-config", () => ({
  auth: {},
  db: {},
  storage: {},
  functions: {},
  analytics: null,
}));
vi.mock("@/hooks/useLedgerMonths", () => ({
  useLedgerMonths: ({ ledgerId }: { ledgerId?: string }) => ({
    isSuccess: !!ledgerId,
    isError: false,
    isLoading: false,
    data: [],
    byMonth: ledgerId
      ? {
          "2026-11": { month: "2026-11", byCategory: { food: { JPY: 41000 } } },
          "2026-12": { month: "2026-12", byCategory: { food: { JPY: 38250 } } },
        }
      : {},
  }),
}));
vi.mock("@/hooks/useGoals", () => ({
  useGoalProgress: () => undefined,
  useLedgerEntriesBetween: () => ({ isSuccess: true, isError: false, data: [] }),
}));

import Modal from "@/components/Modal";
import SectionLabel from "@/components/SectionLabel";
import TitleBar from "@/components/TitleBar";
import { GoalRowView, PastGoalRow } from "@/features/goals/GoalRow";
import { GoalWizard } from "@/features/goals/GoalWizard";
import { linkedNote } from "@/features/circles/circleWords";
import { useVisualHarness } from "@/test/visual";
import { resolvePreset } from "../../../../functions/src/goalPlan";

const TODAY = "2026-12-28";
const personal = {
  id: "l1",
  title: "personal",
  defaultCurrency: "JPY",
  memberUids: ["me"],
  categories: [
    { id: "food", name: "Eating out", order: 0 },
    { id: "groceries", name: "Groceries", order: 1 },
    { id: "coffee", name: "Coffee", order: 2 },
    { id: "housing", name: "Housing", order: 3 },
  ],
} as unknown as Ledger;
const trip = { ...personal, id: "l2", title: "Kyoto with Sam & Kai", memberUids: ["me", "s", "k"] };

const goal = (id: string, extra: Partial<Goal>): Goal =>
  ({
    id,
    ledgerId: "l1",
    scope: { kind: "total" },
    currency: "JPY",
    period: resolvePreset("thisMonth", TODAY),
    target: { kind: "amount", amount: 120000 },
    ...extra,
  }) as Goal;

/** The goals page (mockups: GoalsPage): its title bar, section labels and rows. */
describe("goals (visual)", () => {
  const v = useVisualHarness();

  it("open goals: on track, ahead of pace, over, upcoming; and past ones", async () => {
    v.render(
      <div className="Window GoalsPage" style={{ maxWidth: 560 }}>
        <TitleBar title="goals" meta="4 open">
          <TitleBar.Action label="new goal" glyph="+" onClick={() => {}} />
        </TitleBar>
        <SectionLabel count={4}>open</SectionLabel>
        <ul className="GoalList">
          <GoalRowView
            goal={goal("a", { scope: { kind: "total", everydayOnly: true }, circleIds: ["c1"] })}
            ledger={personal}
            today={TODAY}
            circles={["january, gently"]}
            onOpen={() => {}}
            progress={{
              phase: "running",
              spent: 84200,
              limit: 120000,
              share: 0.702,
              elapsedShare: 28 / 31,
              daysLeft: 4,
              state: "onTrack",
            }}
          />
          <GoalRowView
            goal={goal("b", {
              scope: { kind: "categories", categoryIds: ["food", "coffee"] },
              target: { kind: "relative", percent: 80, baseline: "previous" },
            })}
            ledger={personal}
            today={TODAY}
            showLog
            onOpen={() => {}}
            progress={{
              phase: "running",
              spent: 31000,
              limit: 32800,
              share: 0.945,
              elapsedShare: 28 / 31,
              daysLeft: 4,
              state: "ahead",
            }}
          />
          <GoalRowView
            goal={goal("c", {
              ledgerId: "l2",
              scope: { kind: "keyword", query: "coffee OR cafe" },
              target: { kind: "amount", amount: 6000 },
            })}
            ledger={trip}
            today={TODAY}
            showLog
            onOpen={() => {}}
            progress={{
              phase: "running",
              spent: 7350,
              limit: 6000,
              share: 1.225,
              elapsedShare: 28 / 31,
              daysLeft: 4,
              state: "over",
            }}
          />
          <GoalRowView
            goal={goal("d", { period: resolvePreset("nextYear", TODAY) })}
            ledger={personal}
            today={TODAY}
            onOpen={() => {}}
            progress={{
              phase: "upcoming",
              spent: 0,
              limit: 120000,
              share: 0,
              elapsedShare: 0,
              daysLeft: 365,
              state: "onTrack",
            }}
          />
        </ul>
        <SectionLabel count={2}>past</SectionLabel>
        <ul className="GoalList GoalList--past">
          <PastGoalRow
            goal={goal("e", {
              period: { kind: "month", start: "2026-11-01", end: "2026-11-30" },
              result: { status: "met", spent: 98500, limit: 120000 } as Goal["result"],
            })}
            ledger={personal}
            today={TODAY}
          />
          <PastGoalRow
            goal={goal("f", {
              scope: { kind: "categories", categoryIds: ["food"] },
              period: { kind: "month", start: "2026-10-01", end: "2026-10-31" },
              target: { kind: "amount", amount: 25000 },
              result: { status: "missed", spent: 31200, limit: 25000 } as Goal["result"],
            })}
            ledger={personal}
            today={TODAY}
          />
        </ul>
      </div>,
    );
    const text = v.container.textContent ?? "";
    expect(text).toContain("everyday spending under 120,000 JPY");
    expect(text).toContain("ahead of pace · 4 days left");
    expect(text).toContain("1,350 JPY over");
    expect(text).toContain("starts 1 jan");
    expect(text).toContain("✓ met");
    expect(text).toContain("· in january, gently");
    await v.sizes("goals · open and past");
  });

  it("a goal in circles: its days are theirs, and it can't be deleted yet", async () => {
    v.render(
      <Modal isOpen onClose={() => {}} className="GoalSheet">
        <Modal.Header title="goal" />
        <Modal.Body>
          <GoalWizard
            ledgers={[personal]}
            today={TODAY}
            goal={goal("a", { circleIds: ["c1", "c2"] })}
            fixedPeriod={goal("a", {}).period}
            cantDelete={linkedNote(["january, gently", "flatmates"])}
            onCancel={() => {}}
            onSave={() => {}}
          />
        </Modal.Body>
      </Modal>,
    );
    const text = document.getElementById("modal-root")!.textContent ?? "";
    expect(text).toContain("It's in january, gently and flatmates");
    expect(text).not.toContain("delete goal");
    await v.sizes("goals · in circles");
  });

  it("the new-goal wizard: what counts, a percentage's baseline, and the check", async () => {
    v.render(
      <Modal isOpen onClose={() => {}} className="GoalSheet">
        <Modal.Header title="new goal · step 2 of 5" />
        <Modal.Body>
          <GoalWizard
            ledgers={[personal, trip]}
            today={TODAY}
            onCancel={() => {}}
            onSave={() => {}}
          />
        </Modal.Body>
      </Modal>,
    );
    const body = () => document.getElementById("modal-root")!;
    const button = (text: string) =>
      [...body().querySelectorAll("button")].find((b) =>
        b.textContent
          ?.replace(/\(•\)|\( \)/, "")
          .trim()
          .toLowerCase()
          .startsWith(text),
      )!;
    const next = () =>
      act(() =>
        body().querySelector<HTMLButtonElement>(".Wizard__actions .Button--primary")!.click(),
      );

    act(() => button("personal").click());
    next();
    act(() => button("categories").click());
    for (const input of [...body().querySelectorAll<HTMLInputElement>(".Check input")].slice(
      0,
      2,
    )) {
      act(() => input.click());
    }
    await v.sizes("goals · wizard · count");
    next();
    act(() => button("next month").click());
    await v.sizes("goals · wizard · when");
    next();
    // The limit step's reference: december (still running) and a year before.
    act(() => button("an amount").click());
    const amount = body().querySelector<HTMLInputElement>(".GoalWizard__detail input")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        amount,
        "30,000",
      );
      amount.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(body().textContent).toContain("december, the one before");
    expect(body().textContent).toContain("That's 78% of december so far.");
    // December isn't over and january 2026 is before the log's record: november's pace.
    expect(body().textContent).toContain("suggested limits, from november's pace");
    await v.sizes("goals · wizard · limit");
    act(() => button("a percentage").click());
    next();
    expect(body().textContent).toContain("Compared with");
    await v.sizes("goals · wizard · compared with");
    next();
    expect(body().textContent).toContain("Eating out + Groceries under 80% of december");
    expect(body().textContent).toContain("80% of december · 30,600 JPY");
    await v.sizes("goals · wizard · check");
  });

  it("the limit step for the rest of a month: the last whole month, at its pace", async () => {
    v.render(
      <Modal isOpen onClose={() => {}} className="GoalSheet">
        <Modal.Header title="new goal · step 3 of 4" />
        <Modal.Body>
          <GoalWizard ledgers={[personal]} today={TODAY} onCancel={() => {}} onSave={() => {}} />
        </Modal.Body>
      </Modal>,
    );
    const body = () => document.getElementById("modal-root")!;
    const button = (text: string) =>
      [...body().querySelectorAll("button")].find((b) =>
        b.textContent
          ?.replace(/\(•\)|\( \)/, "")
          .trim()
          .toLowerCase()
          .startsWith(text),
      )!;
    const next = () =>
      act(() =>
        body().querySelector<HTMLButtonElement>(".Wizard__actions .Button--primary")!.click(),
      );
    act(() => button("categories").click());
    act(() => body().querySelector<HTMLInputElement>(".Check input")!.click());
    next();
    act(() => button("rest of this month").click());
    next();
    // November's 41,000 JPY over 30 days, for 28–31 december's 4.
    expect(body().textContent).toContain("november, the last whole month");
    expect(body().textContent).toContain("at that pace, about 5,467 JPY over these 4 days");
    await v.sizes("goals · wizard · limit · rest of month");
  });

  it("the limit step for next year, on a log with data only from november", async () => {
    v.render(
      <Modal isOpen onClose={() => {}} className="GoalSheet">
        <Modal.Header title="new goal · step 3 of 4" />
        <Modal.Body>
          <GoalWizard ledgers={[personal]} today={TODAY} onCancel={() => {}} onSave={() => {}} />
        </Modal.Body>
      </Modal>,
    );
    const body = () => document.getElementById("modal-root")!;
    const button = (text: string) =>
      [...body().querySelectorAll("button")].find((b) =>
        b.textContent
          ?.replace(/\(•\)|\( \)/, "")
          .trim()
          .toLowerCase()
          .startsWith(text),
      )!;
    const next = () =>
      act(() =>
        body().querySelector<HTMLButtonElement>(".Wizard__actions .Button--primary")!.click(),
      );
    act(() => button("categories").click());
    act(() => body().querySelector<HTMLInputElement>(".Check input")!.click());
    next();
    act(() => button("next year").click());
    next();
    // November's 41,000 JPY over 30 days, for 365: about 499,000 JPY.
    expect(body().textContent).toContain(
      "data from november · at november's pace, about 499,000 JPY for the year",
    );
    act(() => button("10% less").click());
    await v.sizes("goals · wizard · limit · next year, little history");
  });
});
