import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";

let activity: Record<string, number> = {};
vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({ user: { id: "doc-1", userId: "uid-1", timezone: "UTC" } }),
}));
vi.mock("@/hooks/useLogActivity", () => ({
  useLogActivity: () => ({ activity, isLoading: false }),
}));
vi.mock("@/features/ledger/buddy/knickknacks/useUnseenFinds", () => ({
  useUnseenFinds: () => [],
  useKnickKnackFinds: () => ({ data: [], isLoading: false }),
}));
vi.mock("@/features/dashboard/DashboardFriends", () => ({ DashboardFriends: () => null }));
vi.mock("@/features/dashboard/DashboardGoals", () => ({ DashboardGoals: () => null }));
vi.mock("@/hooks/useLedgerMonthTotals", () => ({
  useLastMonthSummaries: () => ({}),
  useLedgerMonthSummaries: () => ({
    l1: { totals: { JPY: 12000 }, byCategory: { food: { JPY: 12000 } } },
    l2: { totals: { JPY: 6200, CAD: 40 }, byCategory: { food: { JPY: 6200, CAD: 40 } } },
  }),
}));

import { Dashboard } from "@/features/dashboard/Dashboard";
import type { Group } from "@/types/user";
import type { Ledger } from "@/types/ledger";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DAY = 86_400_000;
const at = (ms: number) => ({ toDate: () => new Date(ms), seconds: ms / 1000 });
const group = (id: string, startOffsetDays: number, endOffsetDays: number) =>
  ({
    id,
    title: id,
    members: [{ id: "doc-1" }, { id: "doc-2" }],
    start: at(Date.now() + startOffsetDays * DAY),
    end: at(Date.now() + endOffsetDays * DAY),
  }) as unknown as Group;
const ledger = {
  id: "l1",
  title: "Household",
  memberUids: ["uid-1"],
  defaultCurrency: "JPY",
} as unknown as Ledger;
const budgeted = {
  id: "l2",
  title: "Flat",
  memberUids: ["uid-1", "uid-2"],
  defaultCurrency: "JPY",
  categories: [{ id: "food", name: "food", order: 0, budget: { JPY: 10000 } }],
} as unknown as Ledger;

describe("Dashboard", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    activity = {};
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (groups: Group[], ledgers: Ledger[] = []) =>
    act(() =>
      root.render(
        <MemoryRouter>
          <Dashboard groups={groups} ledgers={ledgers} />
        </MemoryRouter>,
      ),
    );
  const cards = (size: string) =>
    Array.from(container.querySelectorAll<HTMLAnchorElement>(`.LogCard--${size}`));

  it("keeps the knick-knack drawer apart from the logs, and last", () => {
    render([group("seoul", 10, 20)], [ledger]);
    expect(container.querySelector(".Dashboard__now .LogCard")).not.toBeNull();
    expect(container.querySelector(".Dashboard__lists .LogRow")).not.toBeNull();
    expect(container.querySelector(".Dashboard__now .KnickKnackDrawer")).toBeNull();
    // Last in the markup, so phones keep now · lists · friends · drawer.
    expect(
      container.querySelector(".Dashboard--home > :last-child .KnickKnackDrawer"),
    ).not.toBeNull();
  });

  it("makes what's on now cards, and the rest rows", () => {
    const past = [1, 2, 3, 4].map((n) => group(`past${n}`, -30 - n, -10 - n));
    render([group("tokyo", -2, 5), group("seoul", 10, 20), ...past], [ledger]);

    expect(cards("large").map((c) => c.getAttribute("href"))).toEqual(["/g/tokyo", "/l/l1"]);
    const rows = Array.from(container.querySelectorAll<HTMLAnchorElement>(".LogRow"));
    expect(rows.map((r) => r.getAttribute("href"))).toEqual([
      "/g/seoul",
      "/g/past1",
      "/g/past2",
      "/g/past3",
    ]);
    expect(rows.filter((r) => r.classList.contains("LogRow--past"))).toHaveLength(3);
    const seeAll = container.querySelector('a[aria-label="see all 4 in my logs"]');
    expect(seeAll?.getAttribute("href")).toBe("/me#logs");
    expect(seeAll?.textContent).toBe("4");
  });

  it("gives a financial card this month's spending, with the share of its budget", () => {
    render([], [ledger, budgeted]);
    const [household, flat] = cards("large");
    expect(household.querySelector(".LogCard__amount")?.textContent).toBe("12,000 JPY");
    // No budget: who's in it instead.
    expect(household.querySelector(".LogCard__fact")?.textContent).toBe("just you");
    expect(flat.querySelector(".LogCard__kind")?.textContent).toBe("financial · shared");
    expect(flat.querySelector(".LogCard__fact")?.textContent).toBe("62% of budget");
    // Spent in another currency too: the main one is the number, the other under it.
    expect(flat.querySelector(".LogCard__amount")?.textContent).toBe("6,200 JPY");
    expect(flat.querySelector(".LogCard__also")?.textContent).toBe("+ 40 CAD");
  });

  it("gives a social card its day and members, and no spending", () => {
    render([group("tokyo", -2, 5)]);
    const [tokyo] = cards("large");
    expect(tokyo.querySelector(".LogCard__kind")?.textContent).toMatch(/^social · day 3 of \d+$/);
    expect(tokyo.querySelector(".LogCard__amount")).toBeNull();
    expect(tokyo.querySelector(".LogCard__fact")?.textContent).toBe("2 members");
  });

  it("badges and highlights logs with new activity from others", () => {
    activity = { tokyo: 3 };
    render([group("tokyo", -2, 5), group("osaka", -1, 6)]);
    const [tokyo, osaka] = cards("large");
    expect(tokyo.className).toContain("LogCard--fresh");
    expect(tokyo.querySelector(".LogCard__badge")?.textContent).toBe("3");
    expect(tokyo.getAttribute("aria-label")).toBe("tokyo — 3 new posts");
    expect(osaka.querySelector(".LogCard__badge")).toBeNull();
  });

  it("keeps the way to the full history when every ended log is still a card", () => {
    render([group("tokyo", -5, -1)]);
    expect(cards("large")).toHaveLength(1);
    expect(container.textContent).toContain("recently ended");
    expect(container.textContent).toContain("Nothing else ended lately.");
    expect(container.querySelector('a[href="/me#logs"]')?.getAttribute("aria-label")).toBe(
      "see all 1 in my logs",
    );
  });

  it("hides empty optional sections", () => {
    render([group("tokyo", -2, 5)]);
    expect(container.textContent).not.toContain("coming up");
    expect(container.textContent).not.toContain("recently ended");
  });
});
