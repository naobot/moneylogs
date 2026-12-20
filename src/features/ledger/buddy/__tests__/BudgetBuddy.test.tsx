import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import dayjs from "@/utils/configuredDayjs";
import type { Ledger } from "@/types/ledger";

const state = vi.hoisted(() => ({
  now: "2026-11-15T12:00:00Z",
  byMonth: {} as Record<string, unknown>,
  isSuccess: true,
  find: null as null | { id: string; item: "acorn"; ledgerId: string; seenAt: null },
  markFindSeen: vi.fn((..._args: unknown[]) => Promise.resolve()),
  unseenFindArgs: [] as unknown[],
  noSpend: new Set<string>(),
  noSpendLoaded: true,
  /** Days the person spent in another of their logs → that log's title. */
  elsewhere: new Map<string, string>(),
  elsewhereLoading: false,
}));

vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({ user: { id: "u1", userId: "a1", timezone: "UTC" } }),
}));
vi.mock("@/hooks/useNow", () => ({
  useNow: () => dayjs(state.now),
}));
vi.mock("@/hooks/useLedgerMonths", () => ({
  useLedgerMonths: () => ({ byMonth: state.byMonth, isSuccess: state.isSuccess }),
}));

vi.mock("@/hooks/useNoSpendDays", () => ({
  useNoSpendDays: () => ({ days: state.noSpend, isSuccess: state.noSpendLoaded }),
}));

vi.mock("@/hooks/useLoggedDaysElsewhere", () => ({
  useLoggedDaysElsewhere: () => ({ days: state.elsewhere, isLoading: state.elsewhereLoading }),
}));

vi.mock("../knickknacks/useUnseenFinds", () => ({
  useUnseenFind: (userDocId?: string, ledgerId?: string) => {
    state.unseenFindArgs = [userDocId, ledgerId];
    return state.find;
  },
  markFindSeen: state.markFindSeen,
}));

import { BudgetBuddy, BUDDY_HOVER_DELAY } from "../BudgetBuddy";
import { ASLEEP_HOVER_FACE, FACES, HOVER_FACES } from "../faces";
import { CHECK_IN_LINES, NO_SPEND_LINES, REVIEW_LINES } from "../buddyComments";
import { KNICK_KNACKS } from "../knickknacks/catalog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ledger = {
  id: "l1",
  categories: [{ id: "food", name: "Food", order: 0, budget: { CAD: 1000 } }],
} as unknown as Ledger;

const november = (spent: number) => ({
  "2026-11": {
    month: "2026-11",
    entryCount: 1,
    totals: { CAD: spent },
    byCategory: { food: { CAD: spent } },
    byMember: {},
    byDay: { "15": { CAD: spent } },
  },
});

describe("BudgetBuddy", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    state.now = "2026-11-15T12:00:00Z";
    state.byMonth = november(1200); // over budget: alarmed, whatever the day's jitter
    state.isSuccess = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.querySelectorAll(".BuddyBubble").forEach((el) => el.remove());
    vi.useRealTimers();
  });

  const render = () => act(() => root.render(<BudgetBuddy ledger={ledger} />));
  const button = () => container.querySelector<HTMLButtonElement>(".BudgetBuddy");
  const face = () => button()!.querySelector(".BudgetBuddy__face")!.textContent;
  const point = (type: "pointerover" | "pointerout", pointerType = "mouse") =>
    act(() => {
      button()!.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType }));
    });

  it("waits for the month docs before showing a face", () => {
    state.isSuccess = false;
    render();
    expect(button()).toBeNull();
  });

  it("shows how the month is going", () => {
    render();
    expect(FACES.alarmed.resting).toContain(face());
    expect(button()!.getAttribute("aria-label")).toContain("alarmed");
  });

  it("notices a lingering mouse after a beat, and bounces into a ﾆｬｰ face", () => {
    render();
    const resting = face();
    point("pointerover");
    act(() => vi.advanceTimersByTime(BUDDY_HOVER_DELAY - 1));
    expect(face()).toBe(resting);
    act(() => vi.advanceTimersByTime(1));
    expect(face()).toBe(HOVER_FACES[0]);
    expect(button()!.querySelector(".BudgetBuddy__face--react")).not.toBeNull();
    point("pointerout");
    expect(face()).toBe(resting);
    expect(button()!.querySelector(".BudgetBuddy__face--react")).toBeNull();

    // The next hover gets the next face.
    point("pointerover");
    act(() => vi.advanceTimersByTime(BUDDY_HOVER_DELAY));
    expect(face()).toBe(HOVER_FACES[1]);
  });

  it("doesn't react to a pointer just passing over, or to touch", () => {
    render();
    const resting = face();
    point("pointerover");
    point("pointerout");
    act(() => vi.advanceTimersByTime(BUDDY_HOVER_DELAY));
    expect(face()).toBe(resting);
    point("pointerover", "touch");
    act(() => vi.advanceTimersByTime(BUDDY_HOVER_DELAY));
    expect(face()).toBe(resting);
  });

  it("holds its face while the speech bubble is open", () => {
    render();
    act(() => button()!.click());
    const reacting = face();
    expect(FACES.alarmed.click).toContain(reacting);
    const bubble = document.querySelector(".BuddyBubble");
    expect(bubble!.textContent!.length).toBeGreaterThan(0);
    expect(button()!.getAttribute("aria-expanded")).toBe("true");

    act(() => vi.advanceTimersByTime(10_000));
    point("pointerover");
    act(() => vi.advanceTimersByTime(BUDDY_HOVER_DELAY));
    expect(face()).toBe(reacting);

    act(() => button()!.click());
    expect(document.querySelector(".BuddyBubble")).toBeNull();
    expect(FACES.alarmed.resting).toContain(face());
  });

  it("sleeps at night in the viewer's timezone", () => {
    state.now = "2026-11-15T02:00:00Z";
    render();
    expect(FACES.asleep.resting).toContain(face());
    point("pointerover");
    act(() => vi.advanceTimersByTime(BUDDY_HOVER_DELAY));
    expect(face()).toBe(ASLEEP_HOVER_FACE);
    point("pointerout");
    act(() => button()!.click());
    expect(face()).toBe(FACES.asleep.click[0]);
    expect(document.querySelector(".BuddyBubble")!.textContent).toMatch(/zzz|five more|yawn/);
  });

  it("is idle in a month with nothing logged", () => {
    state.byMonth = {};
    render();
    expect(FACES.idle.resting).toContain(face());
  });
});

describe("BudgetBuddy when wary", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    state.now = "2026-11-15T12:00:00Z";
    state.isSuccess = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.querySelectorAll(".BuddyBubble").forEach((el) => el.remove());
  });

  it("reacts to a click with one of its wary faces, never the one it's already making", () => {
    // Pace 1.15: wary, whatever the day's wobble.
    state.byMonth = november(575);
    for (const id of ["a", "b", "c", "d", "e", "f"]) {
      act(() => root.render(<BudgetBuddy ledger={{ ...ledger, id } as Ledger} />));
      const btn = container.querySelector<HTMLButtonElement>(".BudgetBuddy")!;
      const resting = btn.textContent;
      act(() => btn.click());
      const clicked = btn.textContent!;
      expect(FACES.wary.click).toContain(clicked);
      expect(clicked).not.toBe(resting);
      act(() => btn.click());
    }
  });
});

describe("BudgetBuddy evening check-in", () => {
  let container: HTMLDivElement;
  let root: Root;

  /** Spending on each of the given November days. */
  const spending = (days: Record<string, number>) => ({
    "2026-11": {
      month: "2026-11",
      entryCount: Object.keys(days).length,
      totals: { CAD: Object.values(days).reduce((a, b) => a + b, 0) },
      byCategory: {},
      byMember: {},
      byDay: Object.fromEntries(Object.entries(days).map(([dd, v]) => [dd, { CAD: v }])),
    },
  });

  beforeEach(() => {
    localStorage.clear();
    state.noSpend = new Set();
    state.noSpendLoaded = true;
    state.elsewhere = new Map();
    state.elsewhereLoading = false;
    state.isSuccess = true;
    state.byMonth = spending({ "10": 40, "12": 40 }); // nothing today (the 15th)
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.querySelectorAll(".BuddyBubble").forEach((el) => el.remove());
  });

  const render = (id = "l1") =>
    act(() => root.render(<BudgetBuddy ledger={{ ...ledger, id } as Ledger} />));
  const bubbleText = () => document.querySelector(".BuddyBubble")?.textContent ?? null;
  const button = () => container.querySelector<HTMLButtonElement>(".BudgetBuddy")!;

  it("speaks up by itself in the evening when nothing's been spent today", () => {
    state.now = "2026-11-15T18:00:00Z";
    render();
    expect(CHECK_IN_LINES.quiet).toContain(bubbleText());
    expect(button().getAttribute("aria-expanded")).toBe("true");
    expect(FACES.happy.click).toContain(button().textContent);
  });

  it("doesn't ask about a no-spend day when the person spent in another log today", () => {
    state.now = "2026-11-15T18:00:00Z";
    state.elsewhere = new Map([["2026-11-15", "Everyday"]]);
    render();
    expect(bubbleText()).toBeNull();
    // Clicked, it says where the spending went rather than "nothing logged".
    act(() => button().click());
    expect(bubbleText()).not.toMatch(/nothing spent today/);
  });

  it("waits for the other logs, so a day spent elsewhere isn't asked about", () => {
    state.now = "2026-11-15T18:00:00Z";
    state.elsewhereLoading = true;
    render();
    expect(bubbleText()).toBeNull();
    state.elsewhere = new Map([["2026-11-15", "Everyday"]]);
    state.elsewhereLoading = false;
    render();
    expect(bubbleText()).toBeNull();
  });

  it("cheers a confirmed no-spend day once, whichever log, instead of asking", () => {
    state.now = "2026-11-15T18:00:00Z";
    state.noSpend = new Set(["2026-11-15"]);
    render();
    expect(NO_SPEND_LINES).toContain(bubbleText());
    expect(FACES.delighted.click).toContain(button().textContent);
    act(() => button().click()); // close it
    // Not again today, here or in another log, and no "was it a no-spend day?" either.
    render("l2");
    expect(bubbleText()).toBeNull();
  });

  it("cheers as soon as the day is confirmed, any time of day", () => {
    state.now = "2026-11-15T10:00:00Z";
    render();
    expect(bubbleText()).toBeNull();
    state.noSpend = new Set(["2026-11-15"]);
    render();
    expect(NO_SPEND_LINES).toContain(bubbleText());
  });

  it("waits for the no-spend days, so a confirmed day isn't asked about again", () => {
    state.now = "2026-11-15T18:00:00Z";
    state.noSpendLoaded = false;
    render();
    // Not "was today a no-spend day?" (which would use up today's check-in).
    expect(bubbleText()).toBeNull();

    state.noSpend = new Set(["2026-11-15"]);
    state.noSpendLoaded = true;
    render();
    expect(NO_SPEND_LINES).toContain(bubbleText());
  });

  it("keeps quiet before 5pm", () => {
    state.now = "2026-11-15T16:59:00Z";
    render();
    expect(bubbleText()).toBeNull();
  });

  it("only checks in once a day per log", () => {
    state.now = "2026-11-15T18:00:00Z";
    render();
    act(() => button().click()); // close it
    expect(bubbleText()).toBeNull();
    act(() => root.unmount());
    root = createRoot(container);
    render();
    expect(bubbleText()).toBeNull();
    // Another log still gets its own.
    render("l2");
    expect(CHECK_IN_LINES.quiet).toContain(bubbleText());
  });

  it("cheers a day well under the usual", () => {
    state.now = "2026-11-15T19:00:00Z";
    state.byMonth = spending({
      ...Object.fromEntries(
        ["03", "04", "05", "06", "07", "08", "09", "10", "12", "14"].map((d) => [d, 90]),
      ),
      "15": 20,
    });
    render();
    expect(CHECK_IN_LINES.light).toContain(bubbleText());
    expect(FACES.delighted.click).toContain(button().textContent);
  });

  it("doesn't call a day light in a log that rarely sees spending", () => {
    state.now = "2026-11-15T19:00:00Z";
    state.byMonth = spending({ "08": 90, "09": 90, "10": 90, "12": 90, "14": 90, "15": 20 });
    render();
    expect(bubbleText()).toBeNull();
  });

  it("says nothing on an ordinary day", () => {
    state.now = "2026-11-15T19:00:00Z";
    state.byMonth = spending({ "08": 90, "09": 90, "10": 90, "12": 90, "14": 90, "15": 80 });
    render();
    expect(bubbleText()).toBeNull();
  });

  it("goes back to its usual comments once the check-in is closed", () => {
    state.now = "2026-11-15T18:00:00Z";
    render();
    act(() => button().click());
    act(() => button().click());
    const text = bubbleText();
    expect(text).not.toBeNull();
    expect(CHECK_IN_LINES.quiet).not.toContain(text);
  });
});

describe("BudgetBuddy finds", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    state.now = "2026-11-15T12:00:00Z";
    state.byMonth = november(100);
    state.isSuccess = true;
    state.find = { id: "f1", item: "acorn", ledgerId: "l1", seenAt: null };
    state.markFindSeen.mockClear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.querySelectorAll(".BuddyBubble").forEach((el) => el.remove());
    state.find = null;
  });

  const render = () => act(() => root.render(<BudgetBuddy ledger={ledger} />));
  const button = () => container.querySelector<HTMLButtonElement>(".BudgetBuddy")!;
  const bubble = () => document.querySelector<HTMLElement>(".BuddyBubble");

  it("shows a ! beside the buddy when it has found something", () => {
    render();
    expect(button().querySelector(".BudgetBuddy__found")).not.toBeNull();
    expect(button().getAttribute("aria-label")).toContain("found something");
  });

  it("only asks for finds from its own log", () => {
    render();
    expect(state.unseenFindArgs).toEqual(["u1", ledger.id]);
  });

  it("teases the find on click, and reveals it in the pop-up from the bubble", () => {
    render();
    act(() => button().click());
    expect(bubble()!.classList.contains("BuddyBubble--find")).toBe(true);
    // The bubble only teases: it doesn't say what it is, and nothing is seen yet.
    expect(bubble()!.querySelector('svg[aria-label="acorn"]')).toBeNull();
    expect(state.markFindSeen).not.toHaveBeenCalled();

    act(() => bubble()!.querySelector<HTMLButtonElement>(".BuddyBubble__teaser")!.click());
    expect(bubble()).toBeNull();
    const reveal = document.querySelector(".KnickKnackReveal")!;
    expect(reveal.querySelector('svg[aria-label="acorn"]')).not.toBeNull();
    expect(reveal.textContent).toContain(KNICK_KNACKS.acorn.found);
    expect(state.markFindSeen).toHaveBeenCalledWith("u1", "f1");
    expect(button().querySelector(".BudgetBuddy__found")).toBeNull();

    act(() => reveal.querySelector<HTMLButtonElement>(".Modal__footer button")!.click());
    expect(document.querySelector(".KnickKnackReveal")).toBeNull();
  });

  it("talks about the month as usual with nothing found", () => {
    state.find = null;
    render();
    expect(button().querySelector(".BudgetBuddy__found")).toBeNull();
    act(() => button().click());
    expect(bubble()!.classList.contains("BuddyBubble--find")).toBe(false);
    expect(bubble()!.querySelector(".BuddyBubble__teaser")).toBeNull();
    expect(state.markFindSeen).not.toHaveBeenCalled();
  });
});

describe("BudgetBuddy and the month-start review", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    localStorage.clear();
    // The 1st, last month had entries, nothing answered: the review is due.
    state.now = "2026-11-01T12:00:00Z";
    state.isSuccess = true;
    state.noSpend = new Set();
    state.noSpendLoaded = true;
    state.find = null;
    state.byMonth = {
      "2026-10": {
        month: "2026-10",
        entryCount: 4,
        totals: { CAD: 300 },
        byCategory: { food: { CAD: 300 } },
        byMember: {},
        byDay: { "05": { CAD: 300 } },
      },
    };
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.querySelectorAll(".BuddyBubble").forEach((el) => el.remove());
  });

  const bubble = () => document.querySelector(".BuddyBubble");
  const isReviewLine = (text: string | null | undefined) =>
    REVIEW_LINES.some((l) => text?.includes(l.replace("{month}", "october")));

  it("leaves it to the banner: no bubble by itself, and a click just talks", () => {
    act(() => root.render(<BudgetBuddy ledger={ledger} />));
    expect(bubble()).toBeNull();
    act(() => container.querySelector<HTMLButtonElement>(".BudgetBuddy")!.click());
    expect(bubble()).not.toBeNull();
    expect(isReviewLine(bubble()!.textContent)).toBe(false);
    expect(bubble()!.querySelector("button")).toBeNull();
  });
});
