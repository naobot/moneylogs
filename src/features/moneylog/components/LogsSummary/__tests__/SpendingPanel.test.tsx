import { describe, it, expect, beforeEach, afterEach } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import "@/utils/configuredDayjs";
import SpendingPanel from "@/features/moneylog/components/LogsSummary/SpendingPanel";
import type { Currency, Group, LogPost } from "@/types/user";

// Noon-UTC timestamps so day bucketing is stable regardless of the runner's tz.
const JAN = (day: number) => 1705320000 + (day - 15) * 86400; // Jan 15 12:00 UTC
const group = {
  id: "g1",
  title: "Test Group",
  start: { seconds: JAN(15) },
  end: { seconds: JAN(19) },
} as unknown as Group;

const makePost = (amount: number, day: number, currency = "CAD", author = "u1"): LogPost =>
  ({
    id: `p-${currency}-${day}-${amount}`,
    author: { id: author },
    authorName: author,
    currency,
    amount,
    postDate: { seconds: JAN(day) },
    content: "x",
    groupId: "g1",
  }) as unknown as LogPost;

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("SpendingPanel", () => {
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

  const gridText = () => container.querySelector(".SpendingInsights__grid")?.textContent ?? "";
  const clickButton = (label: string) =>
    act(() => {
      const btn = Array.from(container.querySelectorAll("button")).find(
        (b) => b.textContent === label,
      );
      btn!.click();
    });

  it("shows an empty state when there is no spending", () => {
    act(() => root.render(<SpendingPanel scope="mine" user={{}} logPosts={[]} group={group} />));
    expect(container.querySelector(".SpendingPanel__empty")).not.toBeNull();
    expect(container.textContent).toContain("No spending was logged");
  });

  it("shows a loading state instead of the empty message while posts are loading", () => {
    act(() =>
      root.render(<SpendingPanel scope="mine" user={{}} logPosts={[]} group={group} isLoading />),
    );
    expect(container.querySelector(".SpendingPanel__empty .LoadingDots")).not.toBeNull();
    expect(container.textContent).not.toContain("No spending was logged");
  });

  it("phrases group insights as 'the group', not 'this user'", () => {
    act(() =>
      root.render(
        <SpendingPanel scope="group" user={{}} logPosts={[makePost(100, 16)]} group={group} />,
      ),
    );
    const text = gridText();
    expect(text).toContain("the group's average");
    expect(text).toContain("The group had no spending");
    expect(text).not.toContain("This user");
    expect(text).not.toContain("You had");
  });

  it("phrases my insights in the second person", () => {
    act(() =>
      root.render(
        <SpendingPanel scope="mine" user={{}} logPosts={[makePost(100, 16)]} group={group} />,
      ),
    );
    const text = gridText();
    expect(text).toContain("your average");
    expect(text).toContain("You had no spending");
    expect(text).not.toContain("the group");
  });

  it("shows only the active currency's cards and switches with the selector", () => {
    // CAD total 300 (highest → default active), USD total 100
    const logPosts = [makePost(100, 16, "CAD"), makePost(200, 17, "CAD"), makePost(100, 16, "USD")];
    act(() =>
      root.render(<SpendingPanel scope="mine" user={{}} logPosts={logPosts} group={group} />),
    );

    // Default: highest-total currency (CAD) only
    expect(gridText()).toContain("CAD");
    expect(gridText()).not.toContain("USD");

    // A currency selector is present for multi-currency groups
    const currencyButtons = Array.from(container.querySelectorAll("button")).map(
      (b) => b.textContent,
    );
    expect(currencyButtons).toContain("CAD");
    expect(currencyButtons).toContain("USD");

    // Switching currency swaps which cards' figures are shown
    clickButton("USD");
    expect(gridText()).toContain("USD");
    expect(gridText()).not.toContain("CAD");
  });

  it("counts no-spend days across every currency, whichever is selected", () => {
    // Jan 16: CAD spent; Jan 17: a 0 USD post; Jan 18: spent only in USD; 5 days in all.
    const logPosts = [makePost(100, 16, "CAD"), makePost(0, 17, "USD"), makePost(50, 18, "USD")];
    act(() =>
      root.render(<SpendingPanel scope="mine" user={{}} logPosts={logPosts} group={group} />),
    );
    const card = () =>
      Array.from(container.querySelectorAll(".LogsSummary__bubble"))
        .map((b) => b.textContent ?? "")
        .find((t) => t.includes("no spending"))!;
    const before = card();
    expect(before).toContain("1 of 5 days (20.0%)");
    expect(before).toContain("spent on 2 · no post on 2");
    clickButton("USD");
    expect(card()).toBe(before);
  });

  it("gives a group's no-spend days as the average member's", () => {
    // u1: spent 16, nothing spent 17. u2: nothing spent 16. Pooled, only the 17th would
    // count; per member it's 1 each.
    const logPosts = [
      makePost(100, 16, "CAD", "u1"),
      makePost(0, 17, "CAD", "u1"),
      makePost(0, 16, "CAD", "u2"),
    ];
    act(() =>
      root.render(<SpendingPanel scope="group" user={{}} logPosts={logPosts} group={group} />),
    );
    const text = gridText();
    expect(text).toContain(
      "Members had no spending (in any currency) on 1 of 5 days (20.0%) on average",
    );
    expect(text).toContain("spent on 0.5 · no post on 3.5");
  });

  it("labels group averages as combined and adds a per-person breakdown when given groupAnalytics", () => {
    const groupAnalytics = {
      currencyPercentiles: new Map(),
      perPersonDailyAverages: new Map<Currency, number>([["CAD", 42]]),
      perPersonWeeklyAverages: new Map<Currency, number>([["CAD", 294]]),
    };
    act(() =>
      root.render(
        <SpendingPanel
          scope="group"
          user={{}}
          logPosts={[makePost(100, 16)]}
          group={group}
          groupAnalytics={groupAnalytics}
        />,
      ),
    );
    const text = gridText();
    expect(text).toContain("Group total — daily averages:");
    expect(text).toContain("Per person — daily averages:");
    expect(text).toContain("42 CAD");
  });

  it("labels group averages plainly (no 'Group total' / 'Per person' split) without groupAnalytics", () => {
    act(() =>
      root.render(
        <SpendingPanel scope="group" user={{}} logPosts={[makePost(100, 16)]} group={group} />,
      ),
    );
    const text = gridText();
    expect(text).toContain("Daily averages:");
    expect(text).not.toContain("Group total —");
    expect(text).not.toContain("Per person —");
  });

  it("does not show the low-spender alert on the group's own combined view", () => {
    // p25 well above the combined daily average (100) would trip the alert for
    // "mine"/"other" — proves the group tab suppresses it structurally, not because
    // the comparison happens to fail.
    const groupAnalytics = {
      currencyPercentiles: new Map<Currency, { p25: number; p50: number; p75: number }>([
        ["CAD", { p25: 1000, p50: 1000, p75: 1000 }],
      ]),
      perPersonDailyAverages: new Map(),
      perPersonWeeklyAverages: new Map(),
    };
    act(() =>
      root.render(
        <SpendingPanel
          scope="group"
          user={{}}
          logPosts={[makePost(100, 16)]}
          group={group}
          groupAnalytics={groupAnalytics}
        />,
      ),
    );
    expect(gridText()).not.toContain("lowest spenders");
  });

  it("omits the currency selector when there is a single currency", () => {
    act(() =>
      root.render(
        <SpendingPanel
          scope="mine"
          user={{}}
          logPosts={[makePost(100, 16), makePost(50, 17)]}
          group={group}
        />,
      ),
    );
    const labels = Array.from(container.querySelectorAll("button")).map((b) => b.textContent);
    // mode toggle only — no currency chips
    expect(labels).toContain("bars");
    expect(labels).not.toContain("CAD");
  });
});
