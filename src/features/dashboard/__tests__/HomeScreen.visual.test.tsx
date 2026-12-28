import { describe, it, expect, vi, beforeEach, afterEach } from "vite-plus/test";
import { act } from "react";
import { MemoryRouter } from "react-router-dom";

import type { Group } from "@/types/user";
import type { Ledger } from "@/types/ledger";

// Home (S5) as the dashboard lays it out, with its data mocked: Firebase never starts.
vi.mock("@/config/firebase-config", () => ({
  auth: {},
  db: {},
  storage: {},
  functions: {},
  analytics: null,
}));

const NOW = new Date("2026-11-26T19:00:00+09:00");
const DAY = 86_400_000;
const stamp = (date: Date) => ({
  toDate: () => date,
  toMillis: () => date.getTime(),
  seconds: Math.floor(date.getTime() / 1000),
  nanoseconds: 0,
});

const fixtures = vi.hoisted(() => ({
  friends: [] as string[],
  finds: [] as unknown[],
  activity: {} as Record<string, number>,
  /** Open goals, and how each is going (by id). */
  goals: [] as unknown[],
  progress: {} as Record<string, unknown>,
  /** users.yearReview, for the year-in-review row's scenes. */
  yearReview: undefined as Record<string, { openedAt?: unknown }> | undefined,
}));

vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({
    user: {
      id: "me",
      userId: "uid-me",
      timezone: "Asia/Tokyo",
      displayName: "nao",
      yearReview: fixtures.yearReview,
    },
    isLoading: false,
  }),
}));
// Enough of the year logged for the year in review's row (counted from the server).
vi.mock("@/features/yearReview/useReviewPrompt", () => ({
  useReviewEligible: (_ids: unknown, year: number | null) => (year == null ? null : true),
}));
vi.mock("@/hooks/useLogActivity", () => ({
  useLogActivity: () => ({ activity: fixtures.activity, isLoading: false }),
}));
vi.mock("@/hooks/useLedgerMonthTotals", () => ({
  useLastMonthSummaries: () => ({
    home: { totals: { JPY: 95000 }, byCategory: { housing: { JPY: 95000 } } },
    // A budgeted sublog line reads last month too (its fixed costs' set-aside).
    household: { totals: {}, byCategory: {} },
  }),
  useLedgerMonthSummaries: () => ({
    household: { totals: { JPY: 48210 }, byCategory: { food: { JPY: 48210 } } },
    coffee: { totals: { JPY: 1900 }, byCategory: {} },
    bills: { totals: { JPY: 112000 }, byCategory: { rent: { JPY: 112000 } } },
    // Only in the fixed-costs scene: rent paid, the rest everyday.
    home: {
      totals: { JPY: 140210 },
      byCategory: { housing: { JPY: 95000 }, food: { JPY: 45210 } },
    },
  }),
}));
vi.mock("@/features/dashboard/useFriendsByActivity", () => ({
  useFriendsByActivity: () => ({
    friends: fixtures.friends,
    uidOf: (id: string) => `uid-${id}`,
    isLoading: false,
  }),
  heardFromIn: () => new Map(),
}));
vi.mock("@/hooks/useNotifications", () => ({
  useLatestNotifications: () => ({ items: [], unreadCount: 0, isLoading: false, isError: false }),
}));
vi.mock("@/hooks/useGoals", () => ({
  useGoals: () => ({ open: fixtures.goals, past: [], goals: fixtures.goals, isLoading: false }),
  useGoalProgress: (goal: { id: string }) => fixtures.progress[goal.id],
}));
// The goals section's circles: none here (Circles.visual.test.tsx covers them).
vi.mock("@/hooks/useCircles", () => ({
  useCirclesAndInvites: () => ({ circles: [], invites: [], isLoading: false }),
  useCircleMembers: () => ({ data: [], isLoading: false, isSuccess: true }),
}));
vi.mock("@/features/nudges/useNudges", () => ({
  useNudges: () =>
    new Map([
      [
        "mika",
        { id: "mika__me", from: "mika", to: "me", pokes: 3, cheer: "proud", at: stamp(NOW) },
      ],
    ]),
}));
vi.mock("@/hooks/useProfiles", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useProfiles")>()),
  useProfiles: (ids: ReadonlyArray<string>) => ({
    profiles: new Map(ids.map((id) => [id, { id, displayName: id, avatar: null }])),
    isLoading: false,
  }),
}));
vi.mock("@/hooks/useToastContext", () => ({ useToastContext: () => ({ showToast: () => {} }) }));
vi.mock("@/hooks/useFriendships", () => ({
  useFriendships: () => ({ friends: fixtures.friends }),
}));
vi.mock("@/features/ledger/buddy/knickknacks/useUnseenFinds", () => ({
  useUnseenFinds: () => (fixtures.finds as { seenAt: unknown }[]).filter((f) => !f.seenAt),
  useKnickKnackFinds: () => ({ data: fixtures.finds, isLoading: false }),
  markFindSeen: async () => {},
}));
vi.mock("@/features/ledger/buddy/knickknacks/luck", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/ledger/buddy/knickknacks/luck")>()),
  useLuck: () => "pretty_lucky",
}));

import { Dashboard } from "../Dashboard";
import { useVisualHarness } from "@/test/visual";

const group = (id: string, title: string, startDays: number, endDays: number) =>
  ({
    id,
    title,
    start: stamp(new Date(NOW.getTime() + startDays * DAY)),
    end: stamp(new Date(NOW.getTime() + endDays * DAY)),
    members: ["me", "mika", "ken", "sora"].map((m) => ({ id: m })),
  }) as unknown as Group;

const GROUPS = [
  group("osaka", "trip to osaka", -2.3, 4.1),
  group("club", "book club", 4, 30),
  group("kyoto", "kyoto weekend", -20, -17),
  group("october", "october", -40, -26),
  group("camping", "camping trip", -90, -85),
  group("older", "spring cleanout", -200, -195),
];

const ledger = (id: string, title: string, extra: Partial<Ledger> = {}) =>
  ({
    id,
    title,
    memberUids: ["uid-me", "uid-mika"],
    defaultCurrency: "JPY",
    categories: [],
    ...extra,
  }) as unknown as Ledger;

const LEDGERS = [
  ledger("household", "household", {
    categories: [
      {
        id: "food",
        name: "food",
        order: 0,
        budget: { JPY: 77760 },
        sublog: { linkId: "link-coffee" },
      },
    ],
  } as Partial<Ledger>),
  ledger("coffee", "coffee fund", {
    parentLink: {
      linkId: "link-coffee",
      categoryId: "food",
      since: "2026-11",
      linkedBy: "uid-me",
    },
  }),
  ledger("bills", "flat bills"),
];

// Goals on 26 Nov: on track, over, and one that starts next month.
const GOALS = [
  {
    id: "g1",
    ledgerId: "household",
    scope: { kind: "categories", categoryIds: ["food"] },
    currency: "JPY",
    period: { kind: "month", start: "2026-11-01", end: "2026-11-30" },
    target: { kind: "amount", amount: 60000 },
  },
  {
    id: "g2",
    ledgerId: "household",
    scope: { kind: "keyword", query: "coffee" },
    currency: "JPY",
    period: { kind: "month", start: "2026-11-01", end: "2026-11-30" },
    target: { kind: "amount", amount: 5000 },
  },
  {
    id: "g3",
    ledgerId: "household",
    scope: { kind: "total", everydayOnly: true },
    currency: "JPY",
    period: { kind: "month", start: "2026-12-01", end: "2026-12-31" },
    target: { kind: "relative", percent: 80, baseline: "previous" },
  },
];
const running = { phase: "running", elapsedShare: 26 / 30, daysLeft: 5 };
const PROGRESS = {
  g1: { ...running, spent: 48210, limit: 60000, share: 0.8035, state: "onTrack" },
  g2: { ...running, spent: 5600, limit: 5000, share: 1.12, state: "over" },
  g3: {
    phase: "upcoming",
    spent: 0,
    limit: 91000,
    share: 0,
    elapsedShare: 0,
    daysLeft: 31,
    state: "onTrack",
  },
};

const find = (n: number, item: string) => ({
  id: `f${n}`,
  item,
  ledgerId: "household",
  foundAt: stamp(new Date(NOW.getTime() - n * DAY)),
  seenAt: stamp(NOW),
});

const PHONE = { width: 390, height: 844 };
const MEDIUM = { width: 1024, height: 900 };
const WIDE = { width: 1440, height: 900 };

const screen = (ledgers = LEDGERS) => (
  <MemoryRouter initialEntries={["/"]}>
    <Dashboard groups={GROUPS} ledgers={ledgers} />
  </MemoryRouter>
);

// A log with rent (housing: fixed by default) and a monthly total.
const HOME_LEDGER = ledger("home", "home", {
  categories: [
    { id: "food", name: "food", order: 0 },
    { id: "housing", name: "housing", order: 1 },
  ],
  monthlyBudget: { JPY: 150000 },
} as Partial<Ledger>);

const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim();

describe("home screen (visual)", () => {
  const v = useVisualHarness();

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    localStorage.clear();
    fixtures.friends = ["mika", "ken", "sora"];
    fixtures.activity = { household: 3 };
    fixtures.yearReview = undefined;
    fixtures.goals = GOALS;
    fixtures.progress = PROGRESS;
    fixtures.finds = [
      "persimmon",
      "acorn",
      "cherry_blossom",
      "mushroom",
      "maple_leaf",
      "pebble",
      "feather",
      "copper_coin",
    ].map((item, i) => find(i + 1, item));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("on a phone: now as cards, the rest as rows, friends in a row, the drawer open", async () => {
    await v.viewport(PHONE);
    v.render(screen());
    await v.settled();
    const c = v.container;

    // The striped title bar is for wide screens only.
    expect(getComputedStyle(c.querySelector(".Dashboard__title")!).display).toBe("none");

    const cards = [...c.querySelectorAll<HTMLElement>(".LogCard")];
    expect(cards.map((card) => card.querySelector(".LogCard__title")?.textContent)).toEqual([
      "trip to osaka",
      "household",
      "flat bills",
    ]);
    const [osaka, household] = cards;
    expect(text(osaka.querySelector(".LogCard__kind"))).toBe("social · day 3 of 7");
    expect(text(household.querySelector(".LogCard__amount"))).toBe("48,210 JPY");
    expect(text(household.querySelector(".LogCard__fact"))).toBe("62% of budget");
    // New since your last visit: the 4px frame and the tag.
    expect(getComputedStyle(household).borderTopWidth).toBe("4px");
    expect(getComputedStyle(osaka).borderTopWidth).toBe("1px");
    // Both put their content in the same place.
    expect(household.querySelector(".LogCard__title")!.getBoundingClientRect().left).toBe(
      osaka.querySelector(".LogCard__title")!.getBoundingClientRect().left,
    );

    // The sublog hangs under its parent as a row.
    const sublog = c.querySelector(".LogRow--sublog");
    expect(text(sublog?.querySelector(".LogRow__title"))).toBe("↳coffee fund");
    expect(text(sublog?.querySelector(".LogRow__detail"))).toBe("1,900 JPY");
    // Its title a little smaller than its parent card's.
    const sublogTitle = getComputedStyle(sublog!.querySelector(".LogRow__title")!).fontSize;
    const cardTitle = getComputedStyle(household.querySelector(".LogCard__title")!).fontSize;
    expect(parseFloat(sublogTitle)).toBeLessThan(parseFloat(cardTitle));

    const ended = [...c.querySelectorAll(".LogRow--past")];
    expect(ended).toHaveLength(3);
    expect(getComputedStyle(ended[1]).borderTopStyle).toBe("dotted");
    expect(c.querySelector('a[aria-label="see all 4 in my logs"]')).not.toBeNull();

    // Friends in one row, ending on add; the "!" on mika's face.
    const names = [...c.querySelectorAll(".DashboardFriends__list .DashboardFriends__name")];
    expect(names.map((n) => n.textContent)).toEqual(["mika", "ken", "sora", "add"]);
    expect(c.querySelector(".DashboardFriends__nudge")).not.toBeNull();

    // The drawer starts open (PR #298 review), folding away on request.
    const fold = c.querySelector<HTMLButtonElement>(".KnickKnackDrawer .Disclosure__toggle")!;
    expect(fold.getAttribute("aria-expanded")).toBe("true");
    expect(text(c.querySelector(".KnickKnackDrawer .Disclosure__aside")!)).toMatch(
      /^8\/\d+see all/,
    );
    expect(c.querySelectorAll(".KnickKnackDrawer__items li")).toHaveLength(8);

    await v.sizes("home phone");
  });

  it("phone card: total, then spent without fixed costs", async () => {
    await v.viewport(PHONE);
    v.render(screen([HOME_LEDGER]));
    await v.settled();
    const card = [...v.container.querySelectorAll<HTMLElement>(".LogCard")].find(
      (el) => text(el.querySelector(".LogCard__title")) === "home",
    )!;
    expect(text(card.querySelector(".LogCard__amount"))).toBe("140,210 JPY");
    expect(text(card.querySelector(".LogCard__everyday"))).toBe("45,210 JPY without fixed costs");
    // Smaller than the number, right under it.
    const amount = card.querySelector(".LogCard__amount")!;
    const everyday = card.querySelector(".LogCard__everyday")!;
    expect(parseFloat(getComputedStyle(everyday).fontSize)).toBeLessThan(
      parseFloat(getComputedStyle(amount).fontSize),
    );
    expect(everyday.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      amount.getBoundingClientRect().bottom - 1,
    );
    // The budget fact beside the total is the discretionary one: 45,210 of 55,000.
    expect(text(card.querySelector(".LogCard__fact"))).toBe("82% of budget");
    await v.sizes("phone card, without fixed costs");
  });

  it("on a phone: mika's ! opens what she sent, in a bubble", async () => {
    await v.viewport(PHONE);
    v.render(screen());
    await v.settled();
    // Scrolled to, as you would: there's room under the row for what opens.
    v.container.querySelector(".DashboardFriends")!.scrollIntoView({ block: "start" });
    act(() =>
      v.container.querySelector<HTMLButtonElement>(".DashboardFriends__nudge button")!.click(),
    );
    await v.settled();
    const bubble = document.querySelector('[role="dialog"][aria-label="From mika"]')!;
    // It hangs under mika's face and name, not over the row.
    const mika = v.container.querySelector(".DashboardFriends__friend")!.getBoundingClientRect();
    expect(bubble.getBoundingClientRect().top).toBeGreaterThanOrEqual(mika.bottom);
    expect(text(bubble.querySelector(".NudgeBubble__text"))).toBe(
      "mika poked you ×3 · proud of you",
    );
    await v.sizes("home phone · nudge bubble");
  });

  it("on a phone: a friend's menu, poke · cheer and profile", async () => {
    await v.viewport(PHONE);
    v.render(screen());
    await v.settled();
    // Scrolled to, as you would: there's room under the row for what opens.
    v.container.querySelector(".DashboardFriends")!.scrollIntoView({ block: "start" });
    const ken = [
      ...v.container.querySelectorAll<HTMLButtonElement>(".DashboardFriends__tile"),
    ].find((b) => b.textContent === "ken")!;
    act(() => ken.click());
    await v.settled();
    const menu = document.querySelector('[role="menu"][aria-label="ken"]')!;
    expect(menu.querySelector('[aria-label="Poke ken"]')).not.toBeNull();
    expect(text(menu.querySelector(".DashboardFriends__profile"))).toBe("profile›");
    await v.sizes("home phone · friend menu");
    // Cheer opens its list in place, inside the menu.
    const cheer = [...menu.querySelectorAll<HTMLButtonElement>("button")].find((b) =>
      b.textContent?.startsWith("cheer"),
    )!;
    act(() => cheer.click());
    await v.settled();
    expect(menu.querySelectorAll('[role="menuitem"]').length).toBeGreaterThan(3);
    await v.sizes("home phone · friend menu, cheers");
  });

  it("on a phone: more friends than the row shows don't widen the page", async () => {
    // Past 12 friends the row ends on "+N more", whose sr-only label is absolutely placed.
    // The page's scroller (.Content__body) is positioned, so unless the row is too, the
    // label escapes the row's clip and the whole page drags sideways onto blank space.
    fixtures.friends = Array.from({ length: 14 }, (_, i) => `friend${i + 1}`);
    await v.viewport(PHONE);
    v.render(
      <div className="Content" style={{ height: PHONE.height }}>
        <div className="Content__body Home">{screen()}</div>
      </div>,
    );
    await v.settled();
    const page = v.container.querySelector<HTMLElement>(".Content__body")!;
    const row = v.container.querySelector<HTMLElement>(".DashboardFriends__list")!;
    expect(text(row.querySelector(".sr-only"))).toBe("and 2 more");
    // The row itself scrolls sideways; the page doesn't.
    expect(row.scrollWidth).toBeGreaterThan(row.clientWidth);
    expect(page.scrollWidth).toBe(page.clientWidth);
  });

  it("on a phone: the drawer folded away", async () => {
    await v.viewport(PHONE);
    v.render(screen());
    await v.settled();
    act(() =>
      v.container
        .querySelector<HTMLButtonElement>(".KnickKnackDrawer .Disclosure__toggle")!
        .click(),
    );
    await v.settled();
    expect(v.container.querySelector(".KnickKnackDrawer__items")).toBeNull();
    v.container.querySelector(".KnickKnackDrawer")!.scrollIntoView();
    await v.snapshot("home phone · drawer folded");
  });

  it("on a phone: goals under now, up to three, linking to /goals", async () => {
    await v.viewport(PHONE);
    v.render(screen());
    await v.settled();
    const goals = v.container.querySelector(".DashboardGoals")!;
    expect(goals.querySelectorAll(".GoalRow")).toHaveLength(3);
    expect(text(goals.querySelector(".GoalRow"))).toContain("food under 60,000 JPY");
    expect(text(goals)).toContain("november · 600 JPY over · 5 days left");
    expect(text(goals)).toContain("starts 1 dec");
    // Under "now" on phones: the lists column comes right after it.
    const now = v.container.querySelector(".Dashboard__now")!;
    expect(now.nextElementSibling?.firstElementChild).toBe(goals);
    await v.sizes("home phone · goals");
  });

  it("on a phone: no goals yet, one line and + new goal", async () => {
    fixtures.goals = [];
    await v.viewport(PHONE);
    v.render(screen());
    await v.settled();
    const goals = v.container.querySelector(".DashboardGoals")!;
    expect(text(goals.querySelector(".Dashboard__empty"))).toBe(
      "Set a goal for a month, a year or a stretch of your own.",
    );
    expect(goals.querySelector('a[href="/goals?new"]')).not.toBeNull();
    await v.snapshot("home phone · no goals");
  });

  it("on a phone: nothing on now, no friends", async () => {
    fixtures.friends = [];
    fixtures.finds = [];
    fixtures.activity = {};
    await v.viewport(PHONE);
    v.render(
      <MemoryRouter>
        <Dashboard groups={GROUPS.slice(1)} ledgers={[]} />
      </MemoryRouter>,
    );
    await v.settled();
    expect(text(v.container.querySelector(".Dashboard__empty"))).toBe("Nothing ongoing right now.");
    expect(v.container.querySelector(".DashboardFriends__tile--add")).not.toBeNull();
    await v.snapshot("home phone · quiet");
  });

  it("medium: logs | lists, then the drawer (open) | friends", async () => {
    await v.viewport(MEDIUM);
    v.render(screen());
    await v.settled();
    const c = v.container;
    expect(c.querySelector(".Dashboard__drawer .KnickKnackDrawer__items")).not.toBeNull();
    expect(c.querySelector(".KnickKnackDrawer .Disclosure")).toBeNull();
    const box = (name: string) => c.querySelector(`.Dashboard__${name}`)!.getBoundingClientRect();
    const [now, lists, drawer, friends] = ["now", "lists", "drawer", "friends"].map(box);
    // Two rows of two columns: the second row starts under the taller of the first.
    expect(lists.top).toBe(now.top);
    expect(lists.left).toBeGreaterThan(now.right);
    expect(drawer.left).toBe(now.left);
    expect(friends.left).toBe(lists.left);
    expect(friends.top).toBe(drawer.top);
    expect(drawer.top).toBeGreaterThan(Math.max(now.bottom, lists.bottom));
    await v.snapshot("home medium");
  });

  it("wide: the title bar, cards three to a row, the two lists stacked beside them", async () => {
    await v.viewport(WIDE);
    v.render(screen());
    await v.settled();
    const c = v.container;
    expect(getComputedStyle(c.querySelector(".Dashboard__title")!).display).toBe("block");
    const tops = [...c.querySelectorAll(".Dashboard__cards > *")].map(
      (el) => el.getBoundingClientRect().top,
    );
    expect(new Set(tops).size).toBe(1);
    const lists = [...c.querySelectorAll(".Dashboard__lists > section")];
    expect(lists[1].getBoundingClientRect().top).toBeGreaterThan(
      lists[0].getBoundingClientRect().bottom,
    );
    await v.snapshot("home wide");
  });

  it("before 24 Dec: no year-in-review row", async () => {
    await v.viewport(PHONE);
    v.render(screen());
    await v.settled();
    expect(v.container.querySelector(".YearReviewNotice")).toBeNull();
  });

  it("on a phone, from 24 Dec: the year in review, fresh, under the buddy's news", async () => {
    vi.setSystemTime(new Date("2026-12-26T19:00:00+09:00"));
    fixtures.finds = [{ ...find(1, "acorn"), seenAt: null }];
    await v.viewport(PHONE);
    v.render(screen());
    await v.settled();
    const c = v.container;
    const news = c.querySelector(".Dashboard__news")!;
    const row = news.querySelector<HTMLElement>(".YearReviewNotice")!;
    expect(text(row)).toBe("your 2026 in review · every log, your finds, your friends›");
    // One group of news: the buddy's find first, the review close under it.
    const find1 = news.querySelector(".BuddyAlerts__find")!.getBoundingClientRect();
    expect(row.getBoundingClientRect().top - find1.bottom).toBeLessThan(12);
    expect(getComputedStyle(row).borderLeftWidth).toBe("4px");
    await v.sizes("home phone · year in review");
  });

  it("once opened: a quiet way back until the season ends", async () => {
    vi.setSystemTime(new Date("2027-01-10T19:00:00+09:00"));
    fixtures.yearReview = { "2026": { openedAt: stamp(NOW) } };
    await v.viewport(PHONE);
    v.render(screen());
    await v.settled();
    const c = v.container;
    expect(c.querySelector(".YearReviewNotice")).toBeNull();
    expect(text(c.querySelector(".HomeYearReview--seen"))).toBe("your 2026 in review ›");
    await v.sizes("home phone · year in review, opened");

    vi.setSystemTime(new Date("2027-02-05T10:00:00+09:00"));
    v.render(screen());
    await v.settled();
    expect(c.querySelector(".HomeYearReview--seen")).toBeNull();
  });

  it("wide: the year in review under the title bar", async () => {
    vi.setSystemTime(new Date("2026-12-26T19:00:00+09:00"));
    await v.viewport(WIDE);
    v.render(screen());
    await v.settled();
    const c = v.container;
    const bar = c.querySelector(".Dashboard__title")!.getBoundingClientRect();
    const row = c.querySelector(".YearReviewNotice")!.getBoundingClientRect();
    expect(row.top).toBeGreaterThan(bar.bottom);
    expect(row.bottom).toBeLessThan(
      c.querySelector(".Dashboard__now")!.getBoundingClientRect().top,
    );
    await v.snapshot("home wide · year in review");
  });
});
