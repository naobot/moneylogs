import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { Link, MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

const state = vi.hoisted(() => ({
  finds: [] as unknown[],
  markFindSeen: vi.fn((..._args: unknown[]) => Promise.resolve()),
  /** The answer so far to each log's review (ledgerId → state); absent = none. */
  reviews: {} as Record<string, { status: string; snoozedUntil?: string } | undefined>,
  /** Entries last month, per log. */
  entries: {} as Record<string, number>,
  saveMonthReview: vi.fn((..._args: unknown[]) => Promise.resolve()),
  track: vi.fn(),
}));
vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({ user: { id: "doc-1", userId: "uid-1", timezone: "UTC" } }),
}));
vi.mock("../knickknacks/useUnseenFinds", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../knickknacks/useUnseenFinds")>()),
  useUnseenFinds: () => state.finds,
  markFindSeen: (...args: unknown[]) => state.markFindSeen(...args),
}));
vi.mock("@/hooks/useMonthReview", () => ({
  useMonthReview: (_user: string, ledgerId: string, month: string | null) => ({
    state: state.reviews[ledgerId] ?? null,
    isLoaded: !!month,
  }),
  saveMonthReview: (...args: unknown[]) => state.saveMonthReview(...args),
}));
vi.mock("@/hooks/useMonthEntryCount", () => ({
  useMonthEntryCount: (ledgerId: string) => state.entries[ledgerId] ?? 0,
}));
vi.mock("@/utils/analytics", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils/analytics")>()),
  track: (...args: unknown[]) => state.track(...args),
}));

import BuddyAlerts from "../BuddyAlerts";
import { buddyAlertFinds, findAlertText, homeReviewLogs, MAX_REVIEW_PROBES } from "../alertFinds";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ts = (ms: number) => ({ toMillis: () => ms });
const find = (id: string, item: string, ledgerId: string | null = "l1", extra = {}) => ({
  id,
  item,
  ledgerId,
  foundAt: ts(Number(id.slice(1))),
  seenAt: null,
  ...extra,
});

const LOGS = [
  { id: "l1", title: "my spending" },
  { id: "l2", title: "household" },
];

describe("buddyAlertFinds", () => {
  const finds = [
    find("f3", "persimmon", "l1"),
    find("f1", "heart_leaf", null),
    find("f2", "holly", null, { source: "gift", giftedBy: "mina" }),
    find("f4", "persimmon", "l2"),
    find("f5", "not_in_this_build", "l1"),
  ] as unknown as Parameters<typeof buddyAlertFinds>[0];

  it("on home: every find not yet shown, oldest first, gifts and unknown items aside", () => {
    expect(buddyAlertFinds(finds, null).map((f) => f.id)).toEqual(["f1", "f3", "f4"]);
  });

  it("on a log's page: only what that log's buddy found", () => {
    expect(buddyAlertFinds(finds, "l1").map((f) => f.id)).toEqual(["f3"]);
  });

  it("says one thing or how many", () => {
    expect(findAlertText(1)).toBe("your budget buddy has something to show you");
    expect(findAlertText(3)).toBe("your budget buddy has 3 things to show you");
  });
});

describe("homeReviewLogs", () => {
  it("checks tracked logs only, active ones before archived ones turned back on", () => {
    const user = {
      archivedLogs: { trip: { seconds: 1 } as never, old: { seconds: 1 } as never },
      logTracking: { trip: true, quiet: false },
    };
    const logs = ["trip", "quiet", "old", "personal"].map((id) => ({ id }));
    expect(homeReviewLogs(user, logs).map((l) => l.id)).toEqual(["personal", "trip"]);
  });

  it("checks at most MAX_REVIEW_PROBES logs, so there's never a listener per log", () => {
    const logs = Array.from({ length: MAX_REVIEW_PROBES + 5 }, (_, i) => ({ id: `l${i}` }));
    expect(homeReviewLogs(null, logs)).toHaveLength(MAX_REVIEW_PROBES);
  });
});

describe("BuddyAlerts", () => {
  let container: HTMLDivElement;
  let root: Root;
  let path = "";

  const Where = () => {
    path = useLocation().pathname + useLocation().search;
    return null;
  };

  const render = (
    scope: "home" | "log",
    ledgers = scope === "home" ? LOGS : [LOGS[0]],
    url = "/",
  ) =>
    act(() =>
      root.render(
        <MemoryRouter initialEntries={[url]}>
          <Routes>
            <Route path="*" element={<BuddyAlerts ledgers={ledgers} scope={scope} />} />
          </Routes>
          <Where />
        </MemoryRouter>,
      ),
    );

  const banner = () => container.querySelector(".BuddyAlerts")!;
  const findRow = () => container.querySelector<HTMLButtonElement>(".BuddyAlerts__find");
  const reviews = () => [...container.querySelectorAll<HTMLElement>(".BuddyAlerts__review")];
  const reveal = () => document.querySelector(".KnickKnackReveal");
  const button = (el: Element, text: string) =>
    [...el.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === text)!;

  const on = (day: string) => vi.setSystemTime(new Date(`${day}T12:00:00Z`));

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    on("2026-12-09");
    state.finds = [];
    state.reviews = {};
    state.entries = {};
    state.markFindSeen.mockClear();
    state.saveMonthReview.mockClear();
    state.track.mockClear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
  });

  it("renders nothing to show when there's nothing waiting", () => {
    render("home");
    expect(banner().childElementCount).toBe(0);
  });

  it("on home: one row for every find, opening the reveal and stepping through them", () => {
    state.finds = [find("f2", "persimmon", "l2"), find("f1", "heart_leaf", null)];
    render("home");
    expect(findRow()!.textContent).toContain("your budget buddy has 2 things to show you");
    expect(container.querySelector('svg[aria-label="persimmon"]')).toBeNull();

    act(() => findRow()!.click());
    expect(reveal()!.textContent).toContain("heart-shaped leaf");
    expect(state.markFindSeen).toHaveBeenCalledWith("doc-1", "f1");
    expect(state.track).toHaveBeenCalledWith("buddy_alert", { kind: "find", from: "home" });
    act(() => reveal()!.querySelector<HTMLButtonElement>(".Modal__footer button")!.click());
    expect(state.markFindSeen).toHaveBeenCalledWith("doc-1", "f2");
  });

  it("on home, a #buddy-news link (an achievement's knick-knack) brings it into view", () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    const renderWithLink = () =>
      act(() =>
        root.render(
          <MemoryRouter initialEntries={["/dashboard#buddy-news"]}>
            <Routes>
              <Route
                path="*"
                element={
                  <>
                    <BuddyAlerts ledgers={LOGS} scope="home" />
                    <Link to="/dashboard#buddy-news" className="relink">
                      again
                    </Link>
                  </>
                }
              />
            </Routes>
            <Where />
          </MemoryRouter>,
        ),
      );
    renderWithLink();
    expect(banner().id).toBe("buddy-news");
    // Finds that arrive after the link still bring it into view.
    expect(scrolled).not.toHaveBeenCalled();
    state.finds = [find("f1", "friendship_bracelet", null)];
    renderWithLink();
    expect(scrolled).toHaveBeenCalledTimes(1);
    expect(findRow()!.textContent).toContain("something to show you");
    // Following the link again while already on /dashboard#buddy-news still brings it into view.
    act(() => container.querySelector<HTMLAnchorElement>(".relink")!.click());
    expect(scrolled).toHaveBeenCalledTimes(2);
    // A log's page has no anchor.
    render("log", [LOGS[0]], "/l/l1#buddy-news");
    expect(banner().id).toBe("");
  });

  it("on a log's page: only that log's finds", () => {
    state.finds = [find("f1", "heart_leaf", null), find("f2", "persimmon", "l2")];
    render("log");
    expect(findRow()).toBeNull();
    state.finds = [...state.finds, find("f3", "persimmon", "l1")];
    render("log");
    expect(findRow()!.textContent).toContain("your budget buddy has something to show you");
  });

  it("asks about last month on the 1st to 3rd, once per log with entries, naming it on home", () => {
    on("2026-12-02");
    state.entries = { l1: 12, l2: 4 };
    state.reviews = { l2: { status: "dismissed" } };
    render("home");
    expect(reviews()).toHaveLength(1);
    expect(reviews()[0].textContent).toContain("my spending:");
    expect(reviews()[0].textContent).toContain("november");
    expect(button(reviews()[0], "ask me tomorrow")).toBeDefined();

    on("2026-12-04");
    render("home");
    expect(reviews()).toHaveLength(0);
  });

  it("on home: shows the first three due reviews, however many logs come before them", () => {
    on("2026-12-02");
    const logs = ["a", "b", "c", "d", "e", "f"].map((id) => ({ id, title: `log ${id}` }));
    // The first three have nothing to ask (empty month, answered, snoozed past today).
    state.entries = { a: 0, b: 3, c: 3, d: 3, e: 3, f: 3 };
    state.reviews = {
      b: { status: "done" },
      c: { status: "snoozed", snoozedUntil: "2026-12-03" },
    };
    render("home", logs);
    expect(reviews().map((r) => r.querySelector(".BuddyAlerts__log")?.textContent)).toEqual([
      "log d: ",
      "log e: ",
      "log f: ",
    ]);

    // Once one is answered, the next due one takes its place.
    state.reviews = { ...state.reviews, e: { status: "dismissed" } };
    render("home", [...logs, { id: "g", title: "log g" }]);
    state.entries = { ...state.entries, g: 1 };
    render("home", [...logs, { id: "g", title: "log g" }]);
    expect(reviews().map((r) => r.querySelector(".BuddyAlerts__log")?.textContent)).toEqual([
      "log d: ",
      "log f: ",
      "log g: ",
    ]);
  });

  it("doesn't ask after an empty month, and doesn't name the log on its own page", () => {
    on("2026-12-01");
    render("log");
    expect(reviews()).toHaveLength(0);
    state.entries = { l1: 3 };
    render("log");
    expect(reviews()[0].textContent).not.toContain("my spending:");
  });

  it("asks again after a snooze, from the day it was put off to", () => {
    on("2026-12-02");
    state.entries = { l1: 3 };
    state.reviews = { l1: { status: "snoozed", snoozedUntil: "2026-12-03" } };
    render("log");
    expect(reviews()).toHaveLength(0);
    on("2026-12-03");
    render("log");
    expect(reviews()).toHaveLength(1);
    // Tomorrow is past the window: no snoozing on the 3rd.
    expect(button(reviews()[0], "ask me tomorrow")).toBeUndefined();
  });

  it("let's look: saves the answer and opens last month's stats", () => {
    on("2026-12-01");
    state.entries = { l2: 5 };
    render("home");
    act(() => button(reviews()[0], "let's look").click());
    expect(state.saveMonthReview).toHaveBeenCalledWith("doc-1", "l2", "2026-11", {
      status: "reviewing",
    });
    expect(path).toMatch(/^\/l\/l2\/stats/);
    expect(path).toContain("2026-11");
    expect(state.track).toHaveBeenCalledWith("buddy_alert", { kind: "review", from: "home" });
  });

  it("ask me tomorrow and not this month save their answers", () => {
    on("2026-12-01");
    state.entries = { l1: 5 };
    render("log");
    act(() => button(reviews()[0], "ask me tomorrow").click());
    expect(state.saveMonthReview).toHaveBeenLastCalledWith("doc-1", "l1", "2026-11", {
      status: "snoozed",
      snoozedUntil: "2026-12-02",
    });
    act(() => button(reviews()[0], "not this month").click());
    expect(state.saveMonthReview).toHaveBeenLastCalledWith("doc-1", "l1", "2026-11", {
      status: "dismissed",
    });
  });
});
