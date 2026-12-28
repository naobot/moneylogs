import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";

vi.mock("@/config/firebase-config", () => ({
  auth: {},
  db: {},
  storage: {},
  functions: {},
  analytics: null,
}));
vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({ user: { id: "doc-me", userId: "uid-me", timezone: "UTC" } }),
}));
vi.mock("@/hooks/useToastContext", () => ({ useToastContext: () => ({ showToast: vi.fn() }) }));
vi.mock("@/hooks/useGetMyLedgers", () => ({
  useGetMyLedgers: () => ({
    isLoading: false,
    ledgers: [{ id: "l1", title: "personal", defaultCurrency: "JPY", categories: [] }],
  }),
}));
vi.mock("@/hooks/useLedgerMonths", () => ({
  useLedgerMonths: () => ({ isSuccess: false, isError: false, byMonth: {}, data: [] }),
}));
vi.mock("@/hooks/useGoals", () => ({
  useGoals: () => ({ open: [], past: [], goals: [], isLoading: false }),
  useGoalMutations: () => ({
    createGoal: { mutate: vi.fn(), isLoading: false },
    updateGoal: { mutate: vi.fn(), isLoading: false },
    deleteGoal: { mutate: vi.fn(), isLoading: false },
  }),
  useGoalProgress: () => undefined,
  useLedgerEntriesBetween: () => ({ isSuccess: true, isError: false, data: [] }),
}));

vi.mock("@/hooks/useCircles", () => ({
  useCirclesAndInvites: () => ({ circles: [], invites: [], isLoading: false }),
  useCircleMembers: () => ({ data: [], isLoading: false, isSuccess: true }),
  useCircleActions: () => ({}),
}));

import { GoalsPage } from "@/features/goals/GoalsPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let search = "";
const Where = () => {
  search = useLocation().search;
  return null;
};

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

const render = (path: string) =>
  act(() =>
    root.render(
      <MemoryRouter initialEntries={[path]}>
        <GoalsPage />
        <Where />
      </MemoryRouter>,
    ),
  );

describe("GoalsPage", () => {
  it("says what a goal is when there are none", () => {
    render("/goals");
    expect(container.textContent).toContain("A goal is a spending limit for a while");
    expect(document.querySelector(".GoalSheet")).toBeNull();
  });

  it("opens the wizard from home's + new goal, and closing drops ?new", () => {
    render("/goals?new");
    expect(document.querySelector(".GoalSheet")).not.toBeNull();
    // One log: the wizard starts on "count".
    expect(document.body.textContent).toContain("What counts?");
    act(() => document.querySelector<HTMLButtonElement>(".Modal__button--close")!.click());
    expect(document.querySelector(".GoalSheet")).toBeNull();
    expect(search).toBe("");
  });
});
