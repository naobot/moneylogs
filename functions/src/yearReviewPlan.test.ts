import { describe, expect, it } from "vite-plus/test";
import {
  buildYearReview,
  calendarOf,
  isCacheFresh,
  untrackedKey,
  isReviewFinal,
  FINAL_REVIEW_CACHE_MS,
  isNoticeDue,
  isReviewOpen,
  noticeId,
  noticeRunYear,
  promptYear,
  longestRun,
  mainCurrencyOf,
  REVIEW_CACHE_MS,
  REVIEW_PLAN_VERSION,
  ReviewEntry,
  weekdayOf,
  YearReviewInput,
} from "./yearReviewPlan";

const ms = (iso: string) => Date.parse(iso);

const base = (over: Partial<YearReviewInput> = {}): YearReviewInput => ({
  year: 2026,
  userDocId: "me",
  defaultCurrency: "CAD",
  ledgers: [
    {
      id: "personal",
      title: "My spending",
      categories: [
        { id: "food", name: "Food" },
        { id: "housing", name: "Housing" },
        { id: "old", name: "Old thing" }, // archived, still named
      ],
      createdAtMs: ms("2026-02-01T00:00:00Z"),
      startedByMe: true,
      otherMemberIds: [],
      entriesInYear: null,
    },
    {
      id: "shared",
      title: "Flat",
      categories: [{ id: "food", name: "Groceries" }],
      createdAtMs: ms("2025-06-01T00:00:00Z"),
      startedByMe: false,
      otherMemberIds: ["bob", "cat"],
      entriesInYear: 40,
    },
  ],
  entries: [],
  noSpendDays: [],
  finds: [],
  giftsGiven: [],
  achievements: [],
  friendships: [],
  posts: [],
  rarityOf: (item) => ({ pebble: "super_common", apple: "rare", acorn: "common" })[item] ?? null,
  ...over,
});

const entry = (over: Partial<ReviewEntry>): ReviewEntry => ({
  ledgerId: "personal",
  amount: 10,
  currency: "CAD",
  categoryId: "food",
  date: "2026-03-02",
  ...over,
});

describe("buildYearReview", () => {
  it("is empty but well-formed for a year with nothing in it", () => {
    const r = buildYearReview(base());
    expect(r.mainCurrency).toBeNull();
    expect(r.entryCount).toBe(0);
    expect(r.months).toEqual(Array(12).fill(0));
    expect(r.biggestMonth).toBeNull();
    expect(r.quietestMonth).toBeNull();
    expect(r.busiestWeekday).toBeNull();
    expect(r.weekendShare).toBeNull();
    expect(r.fixedShare).toBeNull();
    expect(r.categoriesWithFixed).toEqual([]);
    expect(r.firstEntryDate).toBeNull();
    expect(r.biggestEntry).toBeNull();
    expect(r.income).toBeNull();
    expect(r.logsStarted).toBe(1);
    // Nothing undefined: the review is written to Firestore as is.
    expect(JSON.stringify(r)).not.toContain("undefined");
    const walk = (v: unknown): void => {
      expect(v).not.toBeUndefined();
      if (v && typeof v === "object") Object.values(v).forEach(walk);
    };
    walk(r);
  });

  it("adds up spending, refunds and income per currency, main first", () => {
    const r = buildYearReview(
      base({
        entries: [
          entry({ amount: 100, currency: "JPY" }),
          entry({ amount: 50 }),
          entry({ amount: 20, kind: "credit" }), // refund
          entry({ amount: 1000, kind: "credit", categoryId: "__income" }),
        ],
      }),
    );
    expect(r.mainCurrency).toBe("CAD");
    expect(r.totals).toEqual([
      { currency: "CAD", amount: 30 },
      { currency: "JPY", amount: 100 },
    ]);
    expect(r.income).toEqual({ CAD: 1000 });
    expect(r.topCategories.map((c) => c.key)).toEqual(["personal:food"]);
    expect(r.topCategories[0].amount).toBe(30);
    expect(r.topCategories[0].share).toBe(1);
  });

  it("falls back to the most-used currency when the default isn't spent in", () => {
    const entries = [
      entry({ currency: "JPY" }),
      entry({ currency: "JPY" }),
      entry({ currency: "EUR" }),
    ];
    expect(mainCurrencyOf(entries, "CAD")).toBe("JPY");
    expect(mainCurrencyOf(entries, null)).toBe("JPY");
  });

  it("leaves a month or weekday only someone else paid in out of the spending (PR #420 review)", () => {
    const r = buildYearReview(
      base({
        entries: [
          entry({ amount: 30, date: "2026-11-03" }), // a Tuesday
          entry({ amount: 120, date: "2026-12-05", paidBy: "p-mum0000001" }), // a Saturday
          entry({ amount: 120, date: "2026-12-12", paidBy: "p-mum0000001" }),
        ],
      }),
    );
    expect(r.quietestMonth).toBeNull();
    expect(r.biggestMonth).toBe(10);
    expect(r.busiestWeekday).toBe(1);
  });

  it("doesn't pick a currency where only someone else paid (PR #420 review)", () => {
    const entries = [
      entry({ currency: "CAD", amount: 900, paidBy: "p-mum0000001" }),
      entry({ currency: "USD", amount: 30 }),
    ];
    expect(mainCurrencyOf(entries, "CAD")).toBe("USD");
    const r = buildYearReview(base({ entries }));
    expect(r.biggestEntry?.amount).toBe(30);
  });

  it("doesn't pick a currency that only has money coming back in", () => {
    const entries = [
      entry({ currency: "CAD", kind: "credit", amount: 40 }),
      entry({ currency: "USD", amount: 70 }),
    ];
    expect(mainCurrencyOf(entries, "CAD")).toBe("USD");
    const r = buildYearReview(base({ entries }));
    expect(r.mainCurrency).toBe("USD");
    expect(r.biggestEntry?.amount).toBe(70);
  });

  it("shares categories out of what was spent, even when a refund nets the year to zero", () => {
    const r = buildYearReview(
      base({
        entries: [
          entry({ categoryId: "food", amount: 80 }),
          entry({ categoryId: "old", amount: 20 }),
          entry({ categoryId: "food", ledgerId: "shared", amount: 100, kind: "credit" }),
        ],
      }),
    );
    expect(r.categorySpend).toBe(100);
    expect(r.topCategories.map((c) => [c.name, c.share])).toEqual([
      ["Food", 0.8],
      ["Old thing", 0.2],
    ]);
  });

  it("counts each social log once, and none for a post without one", () => {
    const post = (groupId: string) => ({
      createdAtMs: ms("2026-04-01T00:00:00Z"),
      groupId,
      commentCount: 0,
      reactions: {},
    });
    const r = buildYearReview(
      base({ posts: [post("travel"), post("travel"), post("home"), post("")] }),
    );
    expect(r.posts.count).toBe(4);
    expect(r.posts.socialLogs).toBe(2);
  });

  it("keeps each log's categories apart and names archived ones", () => {
    const r = buildYearReview(
      base({
        entries: [
          entry({ ledgerId: "shared", amount: 70 }),
          entry({ amount: 20 }),
          entry({ amount: 10, categoryId: "old" }),
        ],
      }),
    );
    expect(r.topCategories.map((c) => [c.name, c.logTitle])).toEqual([
      ["Groceries", "Flat"],
      ["Food", "My spending"],
      ["Old thing", "My spending"],
    ]);
    expect(r.logsUsed).toBe(2);
    expect(r.categoryCount).toBe(3);
  });

  it("works out months, weekdays, weekend share, runs and fixed costs apart", () => {
    const r = buildYearReview(
      base({
        entries: [
          entry({ date: "2026-03-07", amount: 30 }), // Saturday
          entry({ date: "2026-03-08", amount: 10 }), // Sunday
          entry({ date: "2026-03-09", amount: 60, categoryId: "housing" }), // Monday
          entry({ date: "2026-07-13", amount: 5 }), // Monday
          entry({ date: "2026-07-13", amount: 5, currency: "JPY" }),
          entry({ date: "2025-12-31", amount: 999 }), // another year: dropped
        ],
      }),
    );
    expect(r.entryCount).toBe(5);
    // Housing (fixed by default) is in the total, but not the everyday stats.
    expect(r.totals[0]).toEqual({ currency: "CAD", amount: 105 });
    expect(r.months[2]).toBe(40);
    expect(r.months[6]).toBe(5);
    expect(r.biggestMonth).toBe(2);
    expect(r.quietestMonth).toBe(6);
    expect(r.busiestWeekday).toBe(0);
    expect(r.weekendShare).toBe(0.89);
    expect(r.weekdays).toEqual([2, 0, 0, 0, 0, 1, 1]);
    expect(r.fixedSpend).toBe(60);
    expect(r.fixedShare).toBe(0.57);
    expect(r.daysLogged).toBe(4);
    expect(r.longestLoggingRun).toBe(3);
    expect(r.firstEntryDate).toBe("2026-03-07");
    expect(r.biggestEntry).toEqual({
      amount: 30,
      note: null,
      date: "2026-03-07",
      category: "Food",
    });
  });

  it("keeps fixed costs out of the categories, habits and biggest spend", () => {
    const ledgers = [
      {
        ...base().ledgers[0],
        categories: [
          { id: "food", name: "Food" },
          { id: "housing", name: "Rent" },
          { id: "phone", name: "Phone", fixed: true },
          { id: "utilities", name: "Bills", fixed: false }, // opted out of the default
          { id: "fun", name: "Fun" },
        ],
      },
    ];
    const r = buildYearReview(
      base({
        ledgers,
        entries: [
          ...Array.from({ length: 12 }, (_, i) =>
            entry({
              amount: 1500,
              categoryId: "housing",
              note: "rent",
              date: `2026-${String(i + 1).padStart(2, "0")}-01`,
            }),
          ),
          entry({ amount: 80, categoryId: "phone" }),
          entry({ amount: 50, categoryId: "fun", scheduleId: "s1" }), // scheduled: fixed
          entry({ amount: 900, categoryId: "housing", oneOff: true, note: "new sofa" }),
          entry({ amount: 40, categoryId: "utilities" }),
          entry({ amount: 20, note: "coffee" }),
          entry({ amount: 10, categoryId: "housing", kind: "credit" }), // a refund on rent
        ],
      }),
    );
    expect(r.fixedSpend).toBe(18000 + 80 + 50 - 10);
    expect(r.totals[0].amount).toBe(18000 + 80 + 50 + 900 + 40 + 20 - 10);
    // The one-off is everyday spending, under its category's name.
    expect(r.topCategories.map((c) => [c.name, c.amount, c.fixed])).toEqual([
      ["Rent", 900, false],
      ["Bills", 40, false],
      ["Food", 20, false],
    ]);
    expect(r.categorySpend).toBe(960);
    expect(r.categoryCount).toBe(3);
    // The quiet second list counts them, the one-off in with its fixed category's costs.
    expect(r.categoriesWithFixed.map((c) => [c.name, c.amount, c.fixed])).toEqual([
      ["Rent", 18000 + 900 - 10, true],
      ["Phone", 80, true],
      ["Fun", 50, true],
      ["Bills", 40, false],
      ["Food", 20, false],
    ]);
    expect(r.categoryWithFixedSpend).toBe(18000 + 80 + 50 + 900 + 40 + 20 - 10);
    expect(r.biggestEntry?.note).toBe("new sofa");
    expect(r.habits.map((h) => h.term)).not.toContain("rent");
    expect(r.months[0]).toBe(0);
    expect(r.months[2]).toBe(960);
  });

  it("has no everyday stats when everything was fixed", () => {
    const r = buildYearReview(base({ entries: [entry({ amount: 1500, categoryId: "housing" })] }));
    expect(r.totals[0].amount).toBe(1500);
    expect(r.fixedShare).toBe(1);
    expect(r.biggestEntry).toBeNull();
    expect(r.topCategories).toEqual([]);
    expect(r.biggestMonth).toBeNull();
    expect(r.weekendShare).toBeNull();
  });

  it("counts the person's share of split costs, whoever paid", () => {
    const half = { parts: { me: 1, "p-mia0000001": 1 }, mode: "equal" };
    const r = buildYearReview(
      base({
        entries: [
          entry({ amount: 40, authorUid: "me", split: half }),
          entry({ amount: 30, authorUid: "me", paidBy: "p-mia0000001", split: half }),
          entry({
            amount: 24,
            authorUid: "me",
            paidBy: "p-mia0000001",
            split: { parts: { me: 1 }, mode: "mine" },
          }),
        ],
      }),
    );
    expect(r.totals[0]).toEqual({ currency: "CAD", amount: 20 + 15 + 24 });
    expect(r.months[2]).toBe(59);
  });

  it("picks the biggest spend by the person's share of it, not its price", () => {
    const half = { parts: { me: 1, "p-mia0000001": 1 }, mode: "equal" };
    const r = buildYearReview(
      base({
        entries: [
          entry({ amount: 200, authorUid: "me", note: "dinner", split: half }),
          entry({ amount: 120, authorUid: "me", note: "boots" }),
        ],
      }),
    );
    expect(r.biggestEntry).toMatchObject({ amount: 120, note: "boots" });
    const solo = buildYearReview(
      base({ entries: [entry({ amount: 200, authorUid: "me", note: "dinner", split: half })] }),
    );
    expect(solo.biggestEntry).toMatchObject({ amount: 100, note: "dinner" });
  });

  it("gives a December-only person one month and no quietest month", () => {
    const r = buildYearReview(base({ entries: [entry({ date: "2026-12-20" })] }));
    expect(r.biggestMonth).toBe(11);
    expect(r.quietestMonth).toBeNull();
  });

  it("leaves income out of busy months and weekdays", () => {
    const r = buildYearReview(
      base({
        entries: [
          entry({ date: "2026-03-02", amount: 10 }), // Monday
          entry({ date: "2026-07-04", amount: 900, kind: "credit", categoryId: "__income" }), // Saturday
          entry({ date: "2026-08-01", amount: 900, kind: "credit", categoryId: "__income" }), // Saturday
        ],
      }),
    );
    expect(r.biggestMonth).toBe(2);
    expect(r.quietestMonth).toBeNull();
    expect(r.busiestWeekday).toBe(0);
    expect(r.monthEntryCounts[6]).toBe(1);
  });

  it("finds habits inside notes, however they're written, leaving income out", () => {
    const r = buildYearReview(
      base({
        entries: [
          entry({ note: "Café" }),
          entry({ note: "cafe" }),
          entry({ note: "café w/ Jo" }),
          entry({ note: "bus" }),
          entry({ note: "salary", kind: "credit", categoryId: "__income" }),
        ],
      }),
    );
    expect(r.habits).toEqual([
      { term: "Café", count: 3, examples: ["café w/ Jo"] },
      { term: "bus", count: 1, examples: [] },
    ]);
  });

  it("names shared logs this person logged in, busiest first, with everyone's count", () => {
    const r = buildYearReview(
      base({
        entries: [entry({ ledgerId: "shared" }), entry({ ledgerId: "shared" }), entry({})],
      }),
    );
    expect(r.sharedLogs).toEqual([
      { title: "Flat", memberIds: ["bob", "cat"], memberCount: 3, entries: 40, mine: 2 },
    ]);
    // A shared log they never logged in isn't named.
    expect(buildYearReview(base({ entries: [entry({})] })).sharedLogs).toEqual([]);
  });

  it("counts no-spend days, finds, gifts, achievements, friends and posts in the year", () => {
    const r = buildYearReview(
      base({
        noSpendDays: ["2026-01-01", "2026-01-02", "2026-01-04", "2025-12-31"],
        finds: [
          {
            item: "pebble",
            source: "found",
            foundAtMs: ms("2026-05-01T00:00:00Z"),
            giftedAtMs: null,
          },
          {
            item: "apple",
            source: "found",
            foundAtMs: ms("2026-10-01T00:00:00Z"),
            giftedAtMs: null,
          },
          {
            item: "pebble",
            source: "found",
            foundAtMs: ms("2026-06-01T00:00:00Z"),
            giftedAtMs: null,
          },
          {
            item: "acorn",
            source: "found",
            foundAtMs: ms("2025-10-01T00:00:00Z"),
            giftedAtMs: null,
          },
          {
            item: "acorn",
            source: "gift",
            foundAtMs: ms("2026-01-01T00:00:00Z"),
            giftedAtMs: ms("2026-11-01T00:00:00Z"),
          },
        ],
        giftsGiven: [{ item: "pebble", giftedAtMs: ms("2026-08-01T00:00:00Z") }],
        achievements: [
          { type: "first_gift", unlockedAtMs: ms("2026-08-01T00:00:00Z") },
          { type: "top_spender", unlockedAtMs: ms("2025-08-01T00:00:00Z") },
        ],
        friendships: [
          { friendId: "old", acceptedAtMs: ms("2025-04-01T00:00:00Z") },
          { friendId: "new", acceptedAtMs: ms("2026-04-01T00:00:00Z") },
          { friendId: "legacy", acceptedAtMs: null },
          { friendId: "later", acceptedAtMs: ms("2027-01-03T00:00:00Z") },
        ],
        posts: [
          {
            createdAtMs: ms("2026-04-01T00:00:00Z"),
            groupId: "g1",
            commentCount: 2,
            reactions: { me: ["🎉"], bob: ["🎉", "❤️"] },
          },
          {
            createdAtMs: ms("2026-05-01T00:00:00Z"),
            groupId: "g1",
            commentCount: 1,
            reactions: {},
          },
          {
            createdAtMs: ms("2025-05-01T00:00:00Z"),
            groupId: "g2",
            commentCount: 9,
            reactions: {},
          },
        ],
      }),
    );
    expect(r.noSpendDays).toBe(3);
    expect(r.longestNoSpendRun).toBe(2);
    expect(r.knickKnacks).toEqual({
      found: 3,
      kinds: 2,
      rarest: { item: "apple", rarity: "rare" },
      items: ["apple", "pebble"],
      giftsReceived: 1,
      giftsGiven: 1,
    });
    expect(r.achievements).toEqual(["first_gift"]);
    expect(r.friendsMade).toBe(1);
    expect(r.friendCount).toBe(3);
    expect(r.friends).toEqual([
      { id: "new", isNew: true },
      { id: "old", isNew: false },
      { id: "legacy", isNew: false },
    ]);
    expect(r.posts).toEqual({ count: 2, socialLogs: 1, reactionsReceived: 2, comments: 3 });
  });
});

describe("calendarOf", () => {
  it("marks each day of the year, logged over no-spend", () => {
    const c = calendarOf(
      2026,
      new Set(["2026-01-01", "2026-12-31"]),
      new Set(["2026-01-02", "2026-01-01"]),
    );
    expect(c).toHaveLength(365);
    expect(c.slice(0, 3)).toBe("LN.");
    expect(c.at(-1)).toBe("L");
    expect(calendarOf(2028, new Set(), new Set())).toHaveLength(366);
  });
});

describe("helpers", () => {
  it("weekdayOf counts from Monday", () => {
    expect(weekdayOf("2026-12-07")).toBe(0);
    expect(weekdayOf("2026-12-13")).toBe(6);
  });

  it("longestRun handles gaps, repeats and month ends", () => {
    expect(longestRun([])).toBe(0);
    expect(longestRun(["2026-01-31", "2026-02-01", "2026-02-01", "2026-02-03"])).toBe(2);
  });

  it("opens on 24 Dec and is final from 2 Jan", () => {
    expect(isReviewOpen(2026, "2026-12-23")).toBe(false);
    expect(isReviewOpen(2026, "2026-12-24")).toBe(true);
    expect(isReviewOpen(2026, "2027-03-01")).toBe(true);
    expect(isReviewFinal(2026, "2027-01-01")).toBe(false);
    expect(isReviewFinal(2026, "2027-01-02")).toBe(true);
  });

  it("never opens a year before the first one served", () => {
    expect(isReviewOpen(2023, "2026-12-25")).toBe(false);
    expect(isReviewOpen(2024, "2026-12-25")).toBe(true);
  });

  it("serves the cache while recent: a few hours, or a day once final", () => {
    const now = ms("2026-12-25T00:00:00Z");
    expect(
      isCacheFresh({
        cachedPlanVersion: REVIEW_PLAN_VERSION,
        final: true,
        computedAtMs: now - REVIEW_CACHE_MS,
        now,
      }),
    ).toBe(true);
    expect(
      isCacheFresh({
        cachedPlanVersion: REVIEW_PLAN_VERSION,
        final: true,
        computedAtMs: now - FINAL_REVIEW_CACHE_MS,
        now,
      }),
    ).toBe(false);
    expect(
      isCacheFresh({
        cachedPlanVersion: REVIEW_PLAN_VERSION,
        final: true,
        computedAtMs: null,
        now,
      }),
    ).toBe(false);
    expect(
      isCacheFresh({
        cachedPlanVersion: REVIEW_PLAN_VERSION,
        final: false,
        computedAtMs: now - REVIEW_CACHE_MS + 1,
        now,
      }),
    ).toBe(true);
    expect(
      isCacheFresh({
        cachedPlanVersion: REVIEW_PLAN_VERSION,
        final: false,
        computedAtMs: now - REVIEW_CACHE_MS,
        now,
      }),
    ).toBe(false);
    expect(
      isCacheFresh({
        cachedPlanVersion: REVIEW_PLAN_VERSION,
        final: false,
        computedAtMs: null,
        now,
      }),
    ).toBe(false);
  });
});

describe("prompt and push windows", () => {
  it("prompts from 24 Dec to 31 Jan", () => {
    expect(promptYear("2026-12-23")).toBeNull();
    expect(promptYear("2026-12-24")).toBe(2026);
    expect(promptYear("2027-01-31")).toBe(2026);
    expect(promptYear("2027-02-01")).toBeNull();
    expect(promptYear("2027-06-01")).toBeNull();
  });

  it("runs the push job only from 23 to 27 Dec (UTC)", () => {
    expect(noticeRunYear(Date.UTC(2026, 11, 22, 23))).toBeNull();
    expect(noticeRunYear(Date.UTC(2026, 11, 23, 0))).toBe(2026);
    expect(noticeRunYear(Date.UTC(2026, 11, 27, 23))).toBe(2026);
    expect(noticeRunYear(Date.UTC(2026, 11, 28, 0))).toBeNull();
    expect(noticeRunYear(Date.UTC(2027, 0, 2))).toBeNull();
  });

  it("is due from 10:00 local on the 24th, and any time after", () => {
    expect(isNoticeDue({ year: 2026, today: "2026-12-23", hour: 23 })).toBe(false);
    expect(isNoticeDue({ year: 2026, today: "2026-12-24", hour: 9 })).toBe(false);
    expect(isNoticeDue({ year: 2026, today: "2026-12-24", hour: 10 })).toBe(true);
    expect(isNoticeDue({ year: 2026, today: "2026-12-26", hour: 3 })).toBe(true);
    expect(noticeId(2026)).toBe("year_review_2026");
  });
});

describe("isCacheFresh with untracked logs", () => {
  const now = Date.UTC(2026, 11, 26);
  it("is stale once the untracked logs change, even when final", () => {
    expect(
      isCacheFresh({
        cachedPlanVersion: REVIEW_PLAN_VERSION,
        final: true,
        computedAtMs: now - 1000,
        now,
        untrackedKey: "a",
        cachedUntrackedKey: "",
      }),
    ).toBe(false);
    expect(
      isCacheFresh({
        cachedPlanVersion: REVIEW_PLAN_VERSION,
        final: true,
        computedAtMs: now - 1000,
        now,
        untrackedKey: "a",
        cachedUntrackedKey: "a",
      }),
    ).toBe(true);
  });

  it("rebuilds a review cached before the plan's current version", () => {
    const fresh = { final: true, computedAtMs: now - 1000, now };
    expect(isCacheFresh(fresh)).toBe(false);
    expect(isCacheFresh({ ...fresh, cachedPlanVersion: REVIEW_PLAN_VERSION - 1 })).toBe(false);
    expect(isCacheFresh({ ...fresh, cachedPlanVersion: REVIEW_PLAN_VERSION })).toBe(true);
  });

  it("compares the set, not its order", () => {
    expect(untrackedKey(["b", "a"])).toBe(untrackedKey(new Set(["a", "b"])));
  });
});

// PR #418 review: a cost someone without an account paid isn't the user's spending.
describe("year review and costs paid by someone else", () => {
  it("leaves them out of the totals and the biggest entry", () => {
    const r = buildYearReview(
      base({
        entries: [
          entry({ amount: 30 }),
          entry({ amount: 500, note: "booking", paidBy: "p-mum0000001" }),
        ],
      }),
    );
    expect(r.totals).toEqual([{ currency: "CAD", amount: 30 }]);
    expect(r.biggestEntry?.amount).toBe(30);
  });

  it("leaves them out of a category's entry count, as from its amount (#422)", () => {
    const r = buildYearReview(
      base({
        entries: [
          entry({ categoryId: "food", amount: 30 }),
          entry({ categoryId: "food", amount: 500, paidBy: "p-mum0000001" }),
        ],
      }),
    );
    const food = r.topCategories.find((c) => c.name === "Food");
    expect(food?.amount).toBe(30);
    expect(food?.entryCount).toBe(1);
  });
});
