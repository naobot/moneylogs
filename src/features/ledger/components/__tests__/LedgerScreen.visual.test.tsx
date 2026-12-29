import { describe, it, expect, vi, beforeEach, afterEach } from "vite-plus/test";
import { act } from "react";
import { MemoryRouter } from "react-router-dom";

import type { Ledger as LedgerType, LedgerEntry } from "@/types/ledger";

// The real financial log screen (S1–S2), with its data and its backend-bound parts mocked:
// Firebase never starts, and the modals that open from it are closed anyway.
vi.mock("@/config/firebase-config", () => ({
  auth: {},
  db: {},
  storage: {},
  functions: {},
  analytics: null,
}));
// Which logs this person untracked (utils/trackedLogs); reset after each test.
const tracking = vi.hoisted(() => ({
  logTracking: undefined as Record<string, boolean> | undefined,
  /** users.yearReview, for the year in review's scenes. */
  yearReview: undefined as Record<string, { openedAt?: unknown }> | undefined,
}));
vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({
    user: {
      logTracking: tracking.logTracking,
      yearReview: tracking.yearReview,
      id: "doc-u1",
      userId: "u1",
      displayName: "Momo",
      timezone: "UTC",
      tutorials: {
        ledgerTours: { l1: true, l2: true, credits: true, oneoff: true },
        sublogIntro: true,
        categoryEmojiIntro: true,
      },
    },
  }),
}));
vi.mock("@/hooks/useUserQuery", () => ({
  recordLedgerTour: async () => {},
  updateUserFields: async () => {},
}));
// The viewer's logs: household (the coffee fund's parent) when a test needs to find it.
const myLogs = vi.hoisted(() => ({ ledgers: [] as unknown[] }));
vi.mock("@/hooks/useGetMyLedgers", () => ({ useGetMyLedgers: () => myLogs }));
vi.mock("@/hooks/useGetLedgerEntries", () => ({
  useGetLedgerEntries: ({ ledgerId }: { ledgerId: string }) => ({
    entries:
      ledgerId === "l1" || ledgerId === "over"
        ? ENTRIES
        : ledgerId === "rent" || ledgerId === "rent-total"
          ? RENT_ENTRIES
          : ledgerId === "credits"
            ? CREDIT_ENTRIES
            : ledgerId === "oneoff"
              ? ONE_OFF_ENTRIES
              : [],
    isLoading: false,
    isError: false,
  }),
}));
// The coffee fund sublog's November, rolled up into household.
// No past notes: the add form's note is the plain field it looks like at rest.
vi.mock("@/hooks/useNoteSuggestions", () => ({ useNoteSuggestions: () => ({}) }));
// The search view's every-month read: November plus a few earlier months.
vi.mock("@/hooks/useAllLedgerEntries", () => ({
  useAllLedgerEntries: () => ({ entries: ALL_ENTRIES, isLoading: false, isError: false }),
}));
vi.mock("@/hooks/useLedgerRollups", () => ({
  useLedgerRollups: ({ ledger, month }: { ledger: { id: string }; month: string }) => ({
    rollups:
      ledger.id === "l1" && month === "2026-11"
        ? [
            {
              month: "2026-11",
              linkId: "k1",
              categoryId: "coffee",
              entryCount: 3,
              totals: { JPY: 1900 },
              byCategory: { coffee: { JPY: 1900 } },
              byMember: { u1: { JPY: 1900 } },
              byDay: { "24": { JPY: 1040 }, "26": { JPY: 860 } },
              countByDay: { "24": 2, "26": 1 },
              names: { u1: "Momo" },
            },
          ]
        : ledger.id === "oneoff" && month === "2026-11"
          ? [
              // The coffee fund's month was one espresso machine, marked one-off.
              {
                month: "2026-11",
                linkId: "k1",
                categoryId: "coffee",
                entryCount: 1,
                totals: { JPY: 25000 },
                byCategory: { coffee: { JPY: 25000 } },
                byMember: { u1: { JPY: 25000 } },
                byDay: { "24": { JPY: 25000 } },
                oneOffByCategory: { coffee: { JPY: 25000 } },
                oneOffByDay: { "24": { JPY: 25000 } },
                oneOffByMember: { u1: { JPY: 25000 } },
                countByDay: { "24": 1 },
                names: { u1: "Momo" },
              },
            ]
          : [],
    isLoading: false,
    isError: false,
  }),
}));
vi.mock("@/hooks/useLedgerEntryQuery", () => {
  const mutation = { mutate: async () => {}, isLoading: false };
  return {
    useLedgerEntryQuery: () => ({ addEntry: mutation, editEntry: mutation, deleteEntry: mutation }),
  };
});
// Spied on by "repeating an entry": what Add sets up after the entry.
const repeatSpies = vi.hoisted(() => ({
  saveCategoryOps: vi.fn(async () => ({ categories: [], budgetsChanged: false })),
  repeatEntry: vi.fn(async () => "set"),
}));
vi.mock("@/hooks/useLedgerCategoryQuery", () => ({
  useLedgerCategoryQuery: () => ({
    saveCategoryOps: { mutate: repeatSpies.saveCategoryOps },
    isCategoryUsed: { mutate: async () => false },
  }),
}));
// Earlier months' summaries, for the trend, "vs last month" and quarters.
const monthDoc = (month: string, total: number) => ({
  month,
  entryCount: 20,
  totals: { JPY: total },
  byCategory: {
    groceries: { JPY: Math.round(total * 0.4) },
    dining: { JPY: Math.round(total * 0.3) },
    transit: { JPY: total - Math.round(total * 0.4) - Math.round(total * 0.3) },
  },
  byMember: { u1: { JPY: total } },
  byDay: { "01": { JPY: total } },
});
vi.mock("@/hooks/useLedgerMonths", () => ({
  useLedgerMonths: () => ({
    byMonth: Object.fromEntries(
      [
        ["2026-06", 61000],
        ["2026-07", 69000],
        ["2026-08", 57000],
        ["2026-09", 74000],
        ["2026-10", 52900],
        ["2026-11", 40890],
      ].map(([m, t]) => [m, monthDoc(m as string, t as number)]),
    ),
    isLoading: false,
  }),
}));
vi.mock("@/hooks/useBudgetSnapshots", () => ({
  useBudgetSnapshots: () => ({ snapshots: [], isLoading: false }),
}));
// The buddy's month review: not under way unless a test says so.
const review = vi.hoisted(() => ({ status: null as string | null }));
vi.mock("@/hooks/useMonthReview", () => ({
  useMonthReview: () => ({ state: review.status ? { status: review.status } : null }),
  saveMonthReview: async () => {},
}));
vi.mock("@/hooks/useLedgerSchedules", () => ({ useLedgerSchedules: () => ({ schedules: [] }) }));
vi.mock("@/hooks/useToastContext", () => ({ useToastContext: () => ({ showToast: () => {} }) }));
vi.mock("@/hooks/useLedgerScheduleQuery", () => ({
  useLedgerScheduleQuery: () => ({ repeatEntry: { mutate: repeatSpies.repeatEntry } }),
}));
// The buddy reads and writes its month review; here it's only its face.
vi.mock("@/features/ledger/buddy/BudgetBuddy", () => ({
  BudgetBuddy: () => <button className="BudgetBuddy BudgetBuddy--happy">ฅ^•ω•^ฅ</button>,
}));
// The buddy's banner reads finds and month reviews: its own visual test covers it.
vi.mock("@/features/ledger/buddy/BuddyAlerts", () => ({ default: () => null }));
// Today's no-spend check reads the person's no-spend days: hidden unless a test says so.
// The month's no-spend checks: none unless a scene sets some (day → status).
const noSpend = vi.hoisted(() => ({
  // "saving": an ask the person has just tapped, waiting on the server.
  days: {} as Record<string, "hidden" | "ask" | "saving" | "confirmed">,
  today: "",
}));
vi.mock("@/features/ledger/noSpend/useNoSpendMonth", () => ({
  useNoSpendMonth: () =>
    Object.entries(noSpend.days).map(([day, status]) => ({
      day,
      isToday: day === noSpend.today,
      status: status === "saving" ? "ask" : status,
      saving: status === "saving",
      confirm: async () => {},
    })),
}));
vi.mock("@/features/logActions/LogActionsModal", () => ({ default: () => null }));
vi.mock("@/features/ledger/import/ImportModal", () => ({ default: () => null }));
vi.mock("@/features/ledger/sublogs/SublogIntro", () => ({ default: () => null }));
vi.mock("@/features/ledger/sublogs/SublogSection", () => ({ default: () => null }));
vi.mock("@/features/share/ShareCardModal", () => ({ default: () => null }));
vi.mock("@/features/invites/FriendPicker", () => ({ default: () => null }));

import { Ledger } from "../Ledger";
import { LedgerStatsView } from "../LedgerStatsView";
import { LedgerSearch } from "../LedgerSearch";
import { PHONE, useVisualHarness } from "@/test/visual";
// The charts' styles load with the app (the social summary's stylesheet), not with them.
import "@/features/moneylog/components/LogsSummary/styles.scss";
import { optionsOf } from "@/test/select";

const MEDIUM = { width: 1024, height: 900 };
const WIDE = { width: 1440, height: 900 };

const LEDGER = {
  id: "l1",
  title: "household",
  max_participants: 4,
  members: [{ id: "doc-u1" }, { id: "doc-u2" }],
  memberUids: ["u1", "u2"],
  defaultCurrency: "JPY",
  categories: [
    { id: "groceries", name: "groceries", order: 0, budget: { JPY: 30000 } },
    { id: "dining", name: "dining out", order: 1, budget: { JPY: 15000 } },
    { id: "trips", name: "weekend trips with the whole family", order: 2 },
    { id: "transit", name: "transit", order: 3 },
    { id: "home", name: "household", order: 4 },
    { id: "coffee", name: "coffee fund", order: 5, sublog: { linkId: "k1" } },
  ],
  monthlyBudget: { JPY: 78000 },
} as unknown as LedgerType;

const entry = (
  id: string,
  categoryId: string,
  amount: number,
  date: string,
  note = "",
  authorUid = "u1",
) => ({
  id,
  amount,
  currency: "JPY",
  categoryId,
  date,
  month: "2026-11",
  note,
  authorUid,
  authorName: authorUid === "u1" ? "Momo" : "Kai",
});

const ENTRIES = [
  entry("e1", "groceries", 2180, "2026-11-26", "tofu, rice, eggs"),
  entry("e2", "dining", 520, "2026-11-26", "flat white before work, and a pastry for later"),
  entry("e3", "transit", 440, "2026-11-26", "", "u2"),
  entry("e4", "dining", 5600, "2026-11-25", "izakaya with team", "u2"),
  entry("e5", "home", 1300, "2026-11-25", "sponges, bin bags"),
  entry("e6", "groceries", 16140, "2026-11-20", "big shop"),
  entry("e7", "trips", 7230, "2026-11-14", "hakone"),
  entry("e8", "dining", 4480, "2026-11-08", "birthday dinner"),
  entry("e9", "transit", 3000, "2026-11-03", "suica top-up"),
] as unknown as LedgerEntry[];

// The same month with rent (housing: fixed by default) paid on the 1st.
const RENT_LEDGER = {
  ...LEDGER,
  id: "rent",
  categories: [...LEDGER.categories, { id: "housing", name: "housing", order: 6 }],
} as unknown as LedgerType;
// Rent under a roomier monthly total: 95,000 set aside, 55,000 to spend.
const RENT_TOTAL_LEDGER = {
  ...RENT_LEDGER,
  id: "rent-total",
  monthlyBudget: { JPY: 150000 },
} as unknown as LedgerType;
const RENT_ENTRIES = [
  ...ENTRIES,
  entry("e10", "housing", 95000, "2026-11-01", "november rent"),
] as unknown as LedgerEntry[];

// The same month under a smaller total: 40,890 spent of 36,000.
const OVER_LEDGER = {
  ...LEDGER,
  id: "over",
  categories: LEDGER.categories.map((c) =>
    c.id === "groceries"
      ? { ...c, budget: { JPY: 20000 } }
      : c.id === "dining"
        ? { ...c, budget: { JPY: 10000 } }
        : c,
  ),
  monthlyBudget: { JPY: 36000 },
} as unknown as LedgerType;

// Rent under the total, and a new laptop marked one-off: counted in no budget.
const ONE_OFF_LEDGER = { ...RENT_TOTAL_LEDGER, id: "oneoff" } as unknown as LedgerType;
const ONE_OFF_ENTRIES = [
  ...RENT_ENTRIES,
  { ...entry("x1", "home", 180000, "2026-11-26", "new laptop"), oneOff: true },
] as unknown as LedgerEntry[];

// The same log with an emoji on most categories (the sublog's too; not on transit).
const EMOJI_LEDGER = {
  ...LEDGER,
  categories: LEDGER.categories.map((c) =>
    c.id === "transit"
      ? c
      : {
          ...c,
          emoji: { groceries: "🥬", dining: "🍜", trips: "🏔️", home: "🧽", coffee: "☕" }[c.id],
        },
  ),
} as unknown as LedgerType;

// The same month with money in: a refund against dining, and pay as income.
const CREDITS_LEDGER = { ...LEDGER, id: "credits" } as unknown as LedgerType;
const CREDIT_ENTRIES = [
  ...ENTRIES,
  { ...entry("c1", "dining", 1800, "2026-11-26", "overcharged at izakaya"), kind: "credit" },
  { ...entry("c2", "__income", 320000, "2026-11-25", "november pay"), kind: "credit" },
] as unknown as LedgerEntry[];

// Earlier months, for search: it reads every month of the log.
const ALL_ENTRIES = [
  ...ENTRIES,
  {
    ...entry("o1", "dining", 1450, "2026-10-18", "coffee and cake with Kai", "u2"),
    month: "2026-10",
  },
  { ...entry("o2", "groceries", 980, "2026-10-03", "coffee beans"), month: "2026-10" },
  { ...entry("o3", "dining", 520, "2025-12-30", "coffee at the station"), month: "2025-12" },
] as unknown as LedgerEntry[];

const screen = (view: "entries" | "stats" | "search" = "entries", ledger = LEDGER, search = "") => (
  <MemoryRouter
    initialEntries={[`/l/${ledger.id}${view === "entries" ? "" : `/${view}`}${search}`]}
  >
    {view === "entries" ? (
      <Ledger ledger={ledger} />
    ) : view === "stats" ? (
      <LedgerStatsView ledger={ledger} />
    ) : (
      <LedgerSearch ledger={ledger} />
    )}
  </MemoryRouter>
);

const click = (el: Element | null) => act(() => (el as HTMLElement).click());

describe("financial log screen (visual)", () => {
  const v = useVisualHarness();

  beforeEach(() => {
    // 26 Nov 2026, early afternoon: the boards' "today".
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-26T13:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
    tracking.logTracking = undefined;
  });

  it("on a phone, a log this person untracked: no buddy, the share row stays", async () => {
    tracking.logTracking = { l1: false };
    await v.viewport(PHONE);
    v.render(screen());
    const c = v.container;
    expect(c.querySelector(".BudgetBuddy")).toBeNull();
    expect(c.querySelector(".Ledger__share")).not.toBeNull();
    await v.snapshot("ledger untracked phone");
  });

  it("on a phone: title bar on the toggle, total, folded form, today's black bar", async () => {
    await v.viewport(PHONE);
    v.render(screen());
    const c = v.container;

    // One unit: the toggle sits flush under the title bar.
    const bar = c.querySelector(".TitleBar")!.getBoundingClientRect();
    const toggle = c.querySelector(".Segmented")!.getBoundingClientRect();
    expect(toggle.top).toBe(bar.bottom);
    // Tools behind ⋯, invite beside it.
    expect(c.querySelector(".Ledger__more")).not.toBeNull();
    expect(c.querySelector('[aria-label="invite"]')).not.toBeNull();
    // No sidebar or aside on phones; the buddy shares the total's row.
    expect(c.querySelector(".LedgerSidebar")).toBeNull();
    expect(c.querySelector(".LedgerSummary__buddy .BudgetBuddy")).not.toBeNull();
    expect(c.querySelector(".LedgerSummary__amount")!.textContent).toContain("42,790");
    expect(c.querySelector(".LedgerSummary__days")!.textContent).toBe("5 days left");
    // The form folds; the breakdown starts folded.
    expect(c.querySelector(".EntryForm__bar")).not.toBeNull();
    expect(c.querySelector(".Breakdown__list")).toBeNull();
    // One black bar: today's.
    expect(c.querySelectorAll(".SectionLabel--today")).toHaveLength(1);
    // The folded breakdown says how many lines it holds; phones leave out "spent".
    expect(c.querySelector(".Breakdown .Disclosure__note")!.textContent).toBe("5 lines");
    expect(getComputedStyle(c.querySelector(".LedgerSummary__spent")!).display).toBe("none");
    // A sublog's day row says where its entries are.
    expect(c.querySelector(".SublogRow__count")!.textContent).toBe(
      "1 entry · logged in its own log",
    );
    await v.sizes("financial log phone");
  });

  for (const status of ["ask", "saving", "confirmed"] as const) {
    it(`on a phone in the evening, nothing logged today: the no-spend check (${status})`, async () => {
      // 27 Nov, 19:00 in Tokyo: today has nothing in it yet.
      vi.setSystemTime(new Date("2026-11-27T10:00:00Z"));
      noSpend.today = "2026-11-27";
      noSpend.days = { "2026-11-27": status };
      try {
        await v.viewport(PHONE);
        v.render(screen());
        const c = v.container;
        const today = c.querySelector(".EntryList__day")!;
        expect(today.querySelector(".SectionLabel--today")!.textContent).toBe(
          "today · Fri 27 Nov0 JPY",
        );
        const check = today.querySelector(".EntryList__dayNote .NoSpendDay")!;
        expect(check.textContent).toBe(
          status === "ask"
            ? "[ ]nothing spent today"
            : status === "saving"
              ? "[ ]nothing spent today...saving"
              : "✓no-spend day",
        );
        // Solid while it asks (and saves), dotted once it's settled.
        expect(getComputedStyle(check).borderTopStyle).toBe(
          status === "confirmed" ? "dotted" : "solid",
        );
        await v.sizes(`financial log phone · no-spend ${status}`);
      } finally {
        noSpend.days = {};
      }
    });
  }

  it("on a phone, earlier empty days this month: their own checks, at 0", async () => {
    // 27 Nov, 19:00 in Tokyo. The 23rd and 22nd are still open; the 21st was confirmed.
    vi.setSystemTime(new Date("2026-11-27T10:00:00Z"));
    noSpend.today = "2026-11-27";
    noSpend.days = {
      "2026-11-27": "ask",
      "2026-11-23": "ask",
      "2026-11-22": "ask",
      "2026-11-21": "confirmed",
    };
    try {
      await v.viewport(PHONE);
      v.render(screen());
      const c = v.container;
      const day = (label: string) =>
        [...c.querySelectorAll(".EntryList__day")].find(
          (d) => d.getAttribute("aria-label") === label,
        )!;
      expect(day("Mon 23 Nov").querySelector(".SectionLabel")!.textContent).toBe("Mon 23 Nov0 JPY");
      expect(day("Mon 23 Nov").querySelector(".NoSpendDay")!.textContent).toBe(
        "[ ]nothing spent on mon 23",
      );
      expect(day("Sat 21 Nov").querySelector(".NoSpendDay")!.textContent).toBe("✓no-spend day");
      // Earlier empty days only show up when the hook offers them, in date order.
      expect(
        [...c.querySelectorAll(".EntryList__day")].map((d) => d.getAttribute("aria-label")),
      ).toEqual([
        "Fri 27 Nov",
        "Thu 26 Nov",
        "Wed 25 Nov",
        "Tue 24 Nov",
        "Mon 23 Nov",
        "Sun 22 Nov",
        "Sat 21 Nov",
        "Fri 20 Nov",
        "Sat 14 Nov",
        "Sun 8 Nov",
        "Tue 3 Nov",
      ]);
      await v.sizes("financial log phone · no-spend earlier days");
    } finally {
      noSpend.days = {};
    }
  });

  it("on a phone, the opened form: [-] where [+] was, the date beside it, then boxes", async () => {
    await v.viewport(PHONE);
    v.render(screen());
    click(v.container.querySelector(".EntryForm__bar"));
    await v.settled();
    const form = v.container.querySelector<HTMLElement>("form.EntryForm")!;
    const date = form.querySelector(".PickerText")!.getBoundingClientRect();
    const fold = form.querySelector('[aria-label="Close entry form"]')!.getBoundingClientRect();
    // One line: [-] at the left, the date right after it, no "date" label.
    expect(Math.abs(date.top + date.height / 2 - (fold.top + fold.height / 2))).toBeLessThan(2);
    expect(fold.left).toBeCloseTo(form.getBoundingClientRect().left + 2, 0);
    expect(date.left).toBeGreaterThanOrEqual(fold.right - 1);
    expect(form.querySelector("input[type=date]")).toHaveAttribute("aria-label", "date");
    // The note has its row to itself; Add fills its row, label centred.
    const fields = form.querySelector(".EntryForm__fields")!.getBoundingClientRect();
    const note = form.querySelector(".EntryForm__cell--note")!.getBoundingClientRect();
    expect(note.width).toBeCloseTo(fields.width, 0);
    const add = form.querySelector<HTMLElement>(".EntryForm__actions .Button")!;
    expect(getComputedStyle(add).justifyContent).toBe("center");
    expect(form.scrollWidth).toBeLessThanOrEqual(form.clientWidth);
    await v.sizes("financial log phone · new entry");
  });

  it("on a phone, repeating an entry: [↻] across from the date, its window, then the chip", async () => {
    await v.viewport(PHONE);
    v.render(screen());
    click(v.container.querySelector(".EntryForm__bar"));
    await v.settled();
    const form = v.container.querySelector<HTMLElement>("form.EntryForm")!;
    click(form.querySelector('[aria-label="Repeat this entry"]'));
    await v.settled();
    const modal = document.querySelector<HTMLElement>(".RepeatEntryModal")!;
    click(Array.from(modal.querySelectorAll("button")).find((b) => b.textContent === "monthly")!);
    await v.settled();
    await v.sizes("financial log phone · repeat this entry");
    click(Array.from(modal.querySelectorAll("button")).find((b) => b.textContent === "Done")!);
    await v.settled();
    const chip = form.querySelector<HTMLElement>(".EntryForm__repeatChip")!;
    expect(chip.textContent).toContain("monthly");
    // On phones the chip has a row of its own, between the date and the boxes.
    const date = form.querySelector(".EntryForm__cell--date")!.getBoundingClientRect();
    const category = form.querySelector(".EntryForm__cell--category")!.getBoundingClientRect();
    const box = chip.getBoundingClientRect();
    expect(box.top).toBeGreaterThanOrEqual(date.bottom);
    expect(box.bottom).toBeLessThanOrEqual(category.top);
    expect(form.scrollWidth).toBeLessThanOrEqual(form.clientWidth);
    await v.sizes("financial log phone · new entry repeating");

    // Add: the entry, then its category made fixed (a repeat needs one), then the schedule.
    const amount = form.querySelector<HTMLInputElement>(".Amount__input")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        amount,
        "1200",
      );
      amount.dispatchEvent(new Event("input", { bubbles: true }));
    });
    click(Array.from(form.querySelectorAll("button")).find((b) => b.textContent === "Add")!);
    await v.settled();
    expect(repeatSpies.saveCategoryOps).toHaveBeenCalledWith(
      expect.objectContaining({ ops: [{ type: "setFixed", id: "groceries", fixed: true }] }),
    );
    expect(repeatSpies.repeatEntry).toHaveBeenCalledWith(
      expect.objectContaining({
        date: "2026-11-26",
        input: expect.objectContaining({ categoryId: "groceries" }),
      }),
    );
  });

  it("wide: the add form folds into its bar too, and opens with Add right of the note", async () => {
    await v.viewport(WIDE);
    v.render(screen());
    const c = v.container;
    expect(c.querySelector("form.EntryForm")).toBeNull();
    const plus = c.querySelector(".EntryForm__barTitle > span")!.getBoundingClientRect();
    click(c.querySelector(".EntryForm__bar"));
    await v.settled();
    const form = c.querySelector<HTMLElement>("form.EntryForm")!;
    const note = form.querySelector(".EntryForm__cell--note")!.getBoundingClientRect();
    const add = form.querySelector(".EntryForm__actions .Button")!.getBoundingClientRect();
    // Add shares the note's row, at the far right.
    expect(Math.abs(add.bottom - note.bottom)).toBeLessThan(2);
    expect(add.left).toBeGreaterThan(note.right);
    // [-] at the top left, its text where the bar's [+] was.
    const fold = form.querySelector<HTMLElement>('[aria-label="Close entry form"]')!;
    const foldText =
      fold.getBoundingClientRect().left + parseFloat(getComputedStyle(fold).paddingLeft);
    expect(Math.abs(foldText - plus.left)).toBeLessThan(1);
    await v.snapshot("financial log wide · new entry");
  });

  it("on a phone with the form, the breakdown and a row's menu open", async () => {
    await v.viewport(PHONE);
    v.render(screen());
    click(v.container.querySelector(".EntryForm__bar"));
    click(v.container.querySelector(".Breakdown .Disclosure__toggle"));
    expect(v.container.querySelectorAll(".Breakdown__line")).toHaveLength(5);
    expect(v.container.querySelector("form.EntryForm")).not.toBeNull();
    await v.snapshot("financial log phone · form and breakdown open");

    click(v.container.querySelector(".EntryList__more"));
    expect(
      [...document.querySelectorAll('[role="menuitem"]')].map((m) => m.textContent?.trim()),
    ).toEqual(["edit", "⋮⋮reorder", "delete"]);
    await v.snapshot("financial log phone · row menu");
  });

  it("on a phone, ⋯ → reorder: handles on your rows in that day, done in its header", async () => {
    await v.viewport(PHONE);
    v.render(screen());
    const c = v.container;
    click(c.querySelector(".EntryList__more"));
    const reorder = [...document.querySelectorAll('[role="menuitem"]')].find((m) =>
      m.textContent?.endsWith("reorder"),
    );
    click(reorder!);
    const today = c.querySelector(".EntryList__day--reordering")!;
    expect(today.querySelector(".SectionLabel--today .SectionLabel__action")!.textContent).toBe(
      "done",
    );
    // Your two rows get handles, Kai's none; every row starts at the same edge.
    const rows = [...today.querySelectorAll<HTMLElement>(".EntryList__row")];
    expect(rows.map((r) => !!r.querySelector(".EntryList__handle"))).toEqual([true, true, false]);
    const lefts = rows.map(
      (r) => r.querySelector(".EntryList__category")!.getBoundingClientRect().left,
    );
    expect(new Set(lefts).size).toBe(1);
    const handle = rows[0]!.querySelector(".EntryList__handle")!.getBoundingClientRect();
    expect(handle.width).toBeGreaterThanOrEqual(44);
    expect(lefts[0]).toBeGreaterThanOrEqual(handle.right);
    // The ⋯ steps aside; other days keep theirs.
    expect(getComputedStyle(today.querySelector(".EntryList__actions")!).display).toBe("none");
    expect(
      c.querySelectorAll(".EntryList__day")[1]!.querySelector(".EntryList__handle"),
    ).not.toBeNull();
    expect(
      getComputedStyle(
        c.querySelectorAll(".EntryList__day")[1]!.querySelector(".EntryList__handle")!,
      ).display,
    ).toBe("none");
    await v.sizes("financial log phone · reordering today");
  });

  it("on a phone, the title bar's ⋯ holds manage, categories and import", async () => {
    await v.viewport(PHONE);
    v.render(screen());
    click(v.container.querySelector(".Ledger__more"));
    const items = [...document.querySelectorAll('[role="menuitem"]')].map((i) =>
      i.textContent?.trim(),
    );
    expect(items).toEqual(["manage", "categories", "import"]);
    await v.snapshot("financial log phone · log actions");
  });

  it("on a phone's stats view: period sub-choice, the summary, then labelled sections", async () => {
    await v.viewport(PHONE);
    v.render(screen("stats"));
    const c = v.container;
    const groups = [...c.querySelectorAll(".Segmented")].map((s) => s.getAttribute("aria-label"));
    expect(groups.slice(0, 2)).toEqual(["View", "Period"]);
    // The same summary as entries: stepper, total, last month under it, the buddy beside.
    expect(c.querySelector(".LedgerSummary__amount")!.textContent).toContain("42,790");
    expect(c.querySelector(".LedgerSummary__compare")!.textContent).toBe("52,900 JPY in october");
    expect(c.querySelector(".LedgerSummary__buddy .BudgetBuddy")).not.toBeNull();
    // No strip, no panel frame: sections under labels, the budget meter in its own.
    const labels = [...c.querySelectorAll(".LedgerStats .SectionLabel__name")].map(
      (h) => h.textContent?.split(" · ")[0],
    );
    expect(labels).toEqual(["budget", "categories", "day by day", "by person", "last 6 months"]);
    expect(getComputedStyle(c.querySelector(".LedgerStats__budget .Meter")!).display).not.toBe(
      "none",
    );
    // Every category's bar is the same length, whatever its amount.
    const tracks = [
      ...c.querySelectorAll('[aria-label="Categories"] .LedgerStats__shares__track'),
    ].map((t) => t.getBoundingClientRect().width);
    expect(new Set(tracks).size).toBe(1);
    // Categories: as day by day, the sort sits at the label's right (an inline select on
    // a phone, tabs wider), beside a pencil that opens the categories window, as the
    // budget's does. Nothing truncates.
    const catLabel = c.querySelector('[aria-label="Categories"] .SectionLabel')!;
    expect(catLabel.querySelector(".SectionLabel__aside .InlineSelect")).not.toBeNull();
    expect(c.querySelector(".LedgerStats .Segmented.SectionTabs")).toBeNull();
    expect(catLabel.querySelector(".SectionLabel__action")!.getAttribute("aria-label")).toBe(
      "manage categories",
    );
    expect(
      c.querySelector('[aria-label="Budget"] .SectionLabel__action')!.getAttribute("aria-label"),
    ).toBe("edit budgets");
    const catName = catLabel.querySelector(".SectionLabel__name")!;
    expect(catName.scrollWidth).toBe(catName.clientWidth);
    // …and the select shares the name's row.
    expect(catLabel.querySelector(".InlineSelect")!.getBoundingClientRect().top).toBeLessThan(
      catName.getBoundingClientRect().bottom,
    );
    // A sublog's row has a note instead of a bar.
    expect(c.querySelector(".LedgerStats__shares__note--long")!.textContent).toBe(
      "a sublog: its entries live in coffee fund",
    );
    // The budget's lines are bulleted flush with its heading.
    const budgetSection = c.querySelector('[aria-label="Budget"]')!;
    expect(
      budgetSection.querySelector(".LedgerStats__lines li")!.getBoundingClientRect().left,
    ).toBe(budgetSection.querySelector(".SectionLabel")!.getBoundingClientRect().left);
    // By person: no swatch column, so names and bars start flush with the heading.
    const people = c.querySelector('[aria-label="By person"]')!;
    const heading = people.querySelector(".SectionLabel")!.getBoundingClientRect().left;
    expect(people.querySelector(".LedgerStats__shares__name")!.getBoundingClientRect().left).toBe(
      heading,
    );
    expect(people.querySelector(".LedgerStats__shares__track")!.getBoundingClientRect().left).toBe(
      heading,
    );
    // Insights start open on phones too (they fold away on request).
    const toggle = c.querySelector<HTMLButtonElement>(".StatsInsights .Disclosure__toggle")!;
    expect(toggle.textContent).toContain("[-] insights");
    const insights = c.querySelector(".StatsInsights__list")!.textContent;
    expect(insights).toContain("dining out is 4,400 JPY under its budget with 5 days left.");
    expect(insights).toMatch(/Weekends took \d+% of the month\./);
    act(() => toggle.click());
    // The column never scrolls sideways, and a section label's rule ends where the
    // title bar's does.
    const body = c.querySelector(".Ledger__body")!;
    expect(c.querySelector(".SectionLabel__action")).not.toBeNull();
    expect(body.scrollWidth).toBe(body.clientWidth);
    expect(body.querySelector(".SectionLabel")!.getBoundingClientRect().right).toBe(
      c.querySelector(".TitleBar")!.getBoundingClientRect().right,
    );
    await v.sizes("financial log stats phone");
  });

  it("on a phone's stats view: fixed costs are left out of the graphs until opted in", async () => {
    // A device that opted out under the old default: the stale key is cleared on a pick.
    localStorage.setItem("ML__stats_hide_fixed", "1");
    await v.viewport(PHONE);
    v.render(screen("stats", RENT_LEDGER));
    const c = v.container;
    const fixedSwitch = c.querySelector<HTMLButtonElement>(".LedgerStats__fixed [role=switch]")!;
    expect(fixedSwitch.getAttribute("aria-checked")).toBe("false");
    const dayByDay = () =>
      c.querySelector('[aria-label="Day by day"] .SpendingChart__ytick')!.textContent;
    // Left out by default; the total above still counts the rent.
    const withoutRent = dayByDay();
    expect(c.querySelector(".LedgerSummary__amount")!.textContent).toContain("135,890");
    await v.snapshot("financial log stats phone · fixed costs left out");
    await click(fixedSwitch);
    expect(fixedSwitch.getAttribute("aria-checked")).toBe("true");
    expect(localStorage.getItem("ML__stats_show_fixed")).toBe("1");
    expect(localStorage.getItem("ML__stats_hide_fixed")).toBeNull();
    // The rent day now sets the scale.
    expect(dayByDay()).not.toBe(withoutRent);
    await v.snapshot("financial log stats phone · fixed costs in graphs");
    await click(fixedSwitch);
    expect(fixedSwitch.getAttribute("aria-checked")).toBe("false");
    expect(localStorage.getItem("ML__stats_show_fixed")).toBeNull();
  });

  // Short names: Chromatic's archive file names join test and scene names (255-byte cap on Linux).
  it("phone meter: rent set aside", async () => {
    await v.viewport(PHONE);
    v.render(screen("entries", RENT_TOTAL_LEDGER));
    const c = v.container;
    const summary = c.querySelector(".LedgerSummary")!;
    // One hatched block first, then the everyday categories.
    const track = summary.querySelector(".Meter__track")!;
    expect(track.firstElementChild!.classList).toContain("Meter__setAside");
    expect(track.firstElementChild!.getAttribute("aria-label")).toBe(
      "fixed costs: 95,000 JPY set aside, 95,000 JPY paid",
    );
    expect(track.querySelectorAll(".Meter__setAside")).toHaveLength(1);
    // The caption is about what's left after rent: 40,890 of 55,000.
    const caption = summary.querySelector(".LedgerSummary__budget")!.textContent;
    expect(caption).toContain("74% of 55,000 JPY to spend");
    expect(caption).not.toContain("over");
    // The total above still counts rent.
    expect(summary.querySelector(".LedgerSummary__amount")!.textContent).toContain("135,890");
    await v.sizes("phone meter, rent set aside");
  });

  it("phone meter: the set-aside tooltip fits", async () => {
    await v.viewport(PHONE);
    v.render(screen("entries", RENT_TOTAL_LEDGER));
    const block = v.container.querySelector<HTMLButtonElement>(".LedgerSummary .Meter__setAside")!;
    act(() => block.focus());
    const tip = document.querySelector<HTMLElement>(".Meter__tip--fixed")!;
    expect(tip.textContent).toBe("fixed costs95,000 JPY set aside95,000 JPY paid");
    // Nothing runs past the tooltip's edge.
    expect(tip.scrollWidth).toBeLessThanOrEqual(tip.clientWidth);
    const right = tip.getBoundingClientRect().right;
    for (const line of tip.querySelectorAll(".Meter__tipLine, .Meter__tipName")) {
      expect(line.getBoundingClientRect().right).toBeLessThanOrEqual(right);
    }
    await v.snapshot("phone meter, set-aside tooltip");
  });

  it("phone stats: rent set aside", async () => {
    await v.viewport(PHONE);
    v.render(screen("stats", RENT_TOTAL_LEDGER));
    const budget = v.container.querySelector('[aria-label="Budget"]')!;
    expect(budget.querySelector(".Meter__setAside")).not.toBeNull();
    expect(budget.querySelector(".LedgerStats__budgetCaption")!.textContent).toContain(
      "74% of 55,000 JPY to spend",
    );
    const lines = budget.querySelector(".LedgerStats__lines")!.textContent;
    expect(lines).toContain("14,110 JPY left to spend.");
    expect(lines).toContain("Fixed costs: 95,000 JPY set aside of the 150,000 JPY budget");
    await v.snapshot("phone stats, rent set aside");
  });

  it("phone: a one-off counts in the total, in no budget", async () => {
    await v.viewport(PHONE);
    v.render(screen("entries", ONE_OFF_LEDGER));
    const c = v.container;
    const summary = c.querySelector(".LedgerSummary")!;
    // The total counts the laptop and the sublog's espresso machine; the meter's caption
    // is as it was without them.
    expect(summary.querySelector(".LedgerSummary__amount")!.textContent).toContain("340,890");
    expect(summary.querySelector(".LedgerSummary__budget")!.textContent).toContain(
      "74% of 55,000 JPY to spend",
    );
    // Its row says so beside the note.
    const row = [...c.querySelectorAll(".EntryList__row")].find((r) =>
      r.textContent?.includes("new laptop"),
    )!;
    // Its icon right after the note, which explains itself.
    const note = row.querySelector(".EntryList__note")!;
    expect(note.firstElementChild).toHaveClass("EntryBadge--oneOff");
    expect(note.textContent).toMatch(/^new laptop 1× · /);
    expect(note.querySelector(".EntryBadge")).toHaveAccessibleName("one-off");

    // The add form: [1×] at the top right; pressed, a badge right after the date: on a
    // phone just its icon, as in the list.
    click(c.querySelector(".EntryForm__bar"));
    await v.settled();
    const form = c.querySelector<HTMLElement>("form.EntryForm")!;
    const button = form.querySelector<HTMLElement>(".EntryForm__oneOff")!;
    expect(button.textContent).toBe("[1×]");
    click(button);
    await v.settled();
    expect(button).toHaveAttribute("aria-pressed", "true");
    const badge = form.querySelector<HTMLElement>(".EntryBadge--oneOff")!;
    expect(badge.closest(".EntryForm__cell--date")).not.toBeNull();
    expect(badge).toHaveClass("EntryBadge--icon");
    expect(badge.textContent).toBe("1×");
    expect(badge).toHaveAccessibleName("one-off");
    expect(form.querySelector(".EntryForm__chips")).toBeNull();
    // A one-off isn't repeated: [↻] steps aside while it's set.
    expect(form.querySelector('[aria-label="Repeat this entry"]')).toBeNull();
    expect(form.scrollWidth).toBeLessThanOrEqual(form.clientWidth);
    await v.sizes("financial log phone · one-off");
    // Tapped, it says what a one-off means, and to use it wisely, and links to the slides.
    click(badge);
    await v.settled();
    const tip = document.querySelector<HTMLElement>('.HelpTip__panel[role="dialog"]')!;
    expect(tip.textContent).toContain("Use it wisely");
    expect(tip.querySelector(".HelpTip__action")).toHaveTextContent("how one-offs work");
    await v.snapshot("financial log phone · one-off, what it means");
    // In the list, a fixed cost's pin after its note explains itself the same way.
    const rent = [...c.querySelectorAll(".EntryList__row")].find((r) =>
      r.textContent?.includes("november rent"),
    )!;
    // Escape closes the form's tip first.
    act(() => {
      badge.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    await v.settled();
    expect(document.querySelector('[role="tooltip"]')).toBeNull();
    click(rent.querySelector('.EntryList__note [aria-label="fixed cost"]'));
    await v.settled();
    expect(document.querySelector('[role="tooltip"]')!.textContent).toMatch(/^fixed cost\./);
    await v.snapshot("financial log phone · a fixed cost's pin, what it means");
  });

  it("wide: a one-off's badge sits right after the date, in words", async () => {
    await v.viewport(WIDE);
    v.render(screen("entries", ONE_OFF_LEDGER));
    const c = v.container;
    await v.settled();
    click(c.querySelector(".EntryForm__bar"));
    await v.settled();
    const form = c.querySelector<HTMLElement>("form.EntryForm")!;
    click(form.querySelector(".EntryForm__oneOff"));
    await v.settled();
    const badge = form.querySelector<HTMLElement>(".EntryBadge--oneOff")!;
    expect(badge.textContent).toBe("one-off");
    const date = form.querySelector<HTMLElement>(".EntryForm__cell--date .PickerText")!;
    const gap = badge.getBoundingClientRect().left - date.getBoundingClientRect().right;
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThan(16);
    await v.snapshot("financial log wide · one-off");
  });

  it("phone stats: a one-off beside its category and under the meter", async () => {
    await v.viewport(PHONE);
    v.render(screen("stats", ONE_OFF_LEDGER));
    const c = v.container;
    const budget = c.querySelector('[aria-label="Budget"]')!;
    expect(budget.querySelector(".LedgerStats__budgetCaption")!.textContent).toContain(
      "74% of 55,000 JPY to spend",
    );
    const lines = budget.querySelector(".LedgerStats__lines")!.textContent;
    expect(lines).toContain("14,110 JPY left to spend.");
    expect(lines).toContain("One-offs: 205,000 JPY, not in the budget.");
    const home = [...c.querySelectorAll('[aria-label="Spending by category"] li')].find((li) =>
      li.textContent?.includes("household"),
    )!;
    expect(home.querySelector(".LedgerStats__shares__amount")!.textContent).toBe("1,300 JPY");
    expect(home.querySelector(".LedgerStats__shares__oneOff")!.textContent).toContain(
      "+180,000 JPY one-off",
    );
    // A sublog whose month was all one-off keeps its row, saying so beside its note.
    const coffee = [...c.querySelectorAll('[aria-label="Spending by category"] li')].find((li) =>
      li.querySelector(".LedgerStats__shares__note"),
    )!;
    expect(coffee.querySelector(".LedgerStats__shares__amount")!.textContent).toBe("0 JPY");
    expect(coffee.querySelector(".LedgerStats__shares__oneOff")!.textContent).toContain(
      "+25,000 JPY one-off",
    );
    // With one-offs out of the graphs, by person leaves the sublog's out too.
    const byPerson = c.querySelector('[aria-label="Spending by person"]');
    expect(byPerson?.textContent).toContain("34,850 JPY");
    expect(c.querySelector(".LedgerStats__fixed")!.textContent).toContain(
      "fixed costs & one-offs in graphs",
    );
    await v.sizes("phone stats, one-off");
  });

  it("stats at medium width: insights open in the aside", async () => {
    await v.viewport(MEDIUM);
    v.render(screen("stats"));
    const list = v.container.querySelector(".Ledger__aside .StatsInsights__list")!;
    // Each bullet sits flush with the header's left edge.
    const header = v.container.querySelector(".Ledger__aside .StatsInsights .Disclosure__toggle")!;
    const bullet = list.querySelector("li")!.getBoundingClientRect();
    expect(bullet.left).toBe(header.getBoundingClientRect().left);
    await v.snapshot("financial log stats medium");
  });

  it("stats wide: the meter in the summary row, once", async () => {
    await v.viewport(WIDE);
    v.render(screen("stats"));
    const c = v.container;
    const meters = [...c.querySelectorAll(".Meter")].filter(
      (m) => getComputedStyle(m).display !== "none" && m.getBoundingClientRect().width > 0,
    );
    expect(meters).toHaveLength(1);
    expect(meters[0].closest(".LedgerSummary")).not.toBeNull();
    // Category rows are table rows: one line each.
    const row = c.querySelector(".LedgerStats__shares li")!.getBoundingClientRect();
    expect(row.height).toBeLessThan(50);
    // In the table, rows without a budget say so; the sublog says where it's logged.
    const unbudgeted = c.querySelector(".LedgerStats__shares--unbudgeted")!;
    expect(unbudgeted.querySelector(".LedgerStats__shares__budget")!.textContent).toBe("no budget");
    expect(getComputedStyle(unbudgeted.querySelector(".LedgerStats__shares__track")!).display).toBe(
      "none",
    );
    expect(
      getComputedStyle(c.querySelector(".LedgerStats__shares__note--short")!).display,
    ).not.toBe("none");
    // Wider than a phone, the sorts are tabs, each the same height over its rule.
    const tabs = ["Categories", "Day by day"].map((name) => {
      const section = c.querySelector(`[aria-label="${name}"]`)!;
      const rule = section.querySelector(".SectionLabel")!.getBoundingClientRect().bottom;
      return rule - section.querySelector(".Segmented.SectionTabs")!.getBoundingClientRect().bottom;
    });
    expect(tabs[0]).toBe(tabs[1]);
    await v.snapshot("financial log stats wide");
  });

  it("a week: its days, last week's total, categories by share", async () => {
    await v.viewport(PHONE);
    v.render(
      <MemoryRouter initialEntries={["/l/l1/stats?week=2026-11-23"]}>
        <LedgerStatsView ledger={LEDGER} />
      </MemoryRouter>,
    );
    const c = v.container;
    const period = [...c.querySelectorAll('.Segmented[aria-label="Period"] .Segmented__option')];
    expect(period.map((o) => o.textContent)).toEqual(["week", "month", "year"]);
    expect(c.querySelector(".PeriodNav__label")!.textContent).toBe("23 Nov – 29 Nov");
    // Mon 23 – Thu 26: 6,900 + 3,140 here, plus the coffee fund's 1,900.
    expect(c.querySelector(".LedgerSummary__amount")!.textContent).toContain("11,940");
    const labels = [...c.querySelectorAll(".LedgerStats .SectionLabel__name")].map(
      (h) => h.textContent?.split(" · ")[0],
    );
    expect(labels).toEqual(["categories", "day by day", "by person"]);
    // Budgets are monthly: no budget section, and no "no budget" on rows.
    expect(c.querySelector(".LedgerStats__shares--unbudgeted")).toBeNull();
    await v.snapshot("financial log stats phone · week");
  });

  it("a week with a one-off: its row counts everyday spending, the one-off beside it", async () => {
    await v.viewport(PHONE);
    v.render(
      <MemoryRouter initialEntries={["/l/oneoff/stats?week=2026-11-23"]}>
        <LedgerStatsView ledger={ONE_OFF_LEDGER} />
      </MemoryRouter>,
    );
    const c = v.container;
    // Mon 23 – Thu 26: 10,040 of everyday spending, the 180,000 laptop, and the coffee
    // fund's 25,000 espresso machine: all in the week's total.
    expect(c.querySelector(".LedgerSummary__amount")!.textContent).toContain("215,040");
    const rows = [...c.querySelectorAll('[aria-label="Spending by category"] li')];
    const household = rows.find((li) => li.textContent?.includes("household"))!;
    expect(household.querySelector(".LedgerStats__shares__amount")!.textContent).toBe("1,300 JPY");
    expect(household.querySelector(".LedgerStats__shares__oneOff")!.textContent).toContain(
      "+180,000 JPY one-off",
    );
    const coffee = rows.find((li) => li.querySelector(".LedgerStats__shares__note"))!;
    expect(coffee.querySelector(".LedgerStats__shares__oneOff")!.textContent).toContain(
      "+25,000 JPY one-off",
    );
    await v.sizes("financial log stats phone · week with a one-off");
  });

  it("an old ?quarter= link still opens its quarter", async () => {
    await v.viewport(PHONE);
    v.render(
      <MemoryRouter initialEntries={["/l/l1/stats?quarter=2026-Q4"]}>
        <LedgerStatsView ledger={LEDGER} />
      </MemoryRouter>,
    );
    const c = v.container;
    expect(c.querySelector(".PeriodNav__label")!.textContent?.toLowerCase()).toContain("q4");
    // The joined toggle keeps its full width (a legacy .Segmented rule once squashed it).
    expect(c.querySelector(".Ledger__views .Segmented")!.getBoundingClientRect().width).toBe(
      c.querySelector(".TitleBar")!.getBoundingClientRect().width,
    );
    const labels = [...c.querySelectorAll(".LedgerStats .SectionLabel__name")].map(
      (h) => h.textContent?.split(" · ")[0],
    );
    expect(labels).toEqual(["budget", "month by month", "categories"]);
    await v.snapshot("financial log stats phone · quarter");
  });

  it("the month review offers to keep this month's budget", async () => {
    // 2 Dec: November's review is under way.
    vi.setSystemTime(new Date("2026-12-02T09:00:00Z"));
    review.status = "reviewing";
    try {
      await v.viewport(PHONE);
      v.render(
        <MemoryRouter initialEntries={["/l/l1/stats?month=2026-11"]}>
          <LedgerStatsView ledger={LEDGER} />
        </MemoryRouter>,
      );
      const card = v.container.querySelector(".MonthReview")!;
      expect(card.querySelector(".MonthReview__text")!.textContent).toBe(
        "November came in 35,210 JPY under budget. Keep 78,000 JPY for december?",
      );
      expect([...card.querySelectorAll("button")].map((b) => b.textContent)).toEqual([
        "keep",
        "change",
      ]);
      await v.sizes("financial log stats phone · month review");
    } finally {
      review.status = null;
    }
  });

  describe("the year in review", () => {
    const stats = (search: string) => (
      <MemoryRouter key={search} initialEntries={[`/l/l1/stats${search}`]}>
        <LedgerStatsView ledger={LEDGER} />
      </MemoryRouter>
    );
    const notice = () => v.container.querySelector<HTMLElement>(".YearReviewNotice");
    // The buddy's share buttons, at the top beside the total (Ledger__shares).
    const shares = () =>
      [...v.container.querySelectorAll(".Ledger__shares button")].map((b) => b.textContent);

    afterEach(() => {
      tracking.yearReview = undefined;
    });

    it("isn't offered before 24 Dec", async () => {
      await v.viewport(PHONE);
      v.render(stats("?month=2026-11"));
      await v.settled();
      expect(notice()).toBeNull();
      expect(shares()).toEqual(["share today", "share november"]);
    });

    it("a month's stats: fresh under the summary, on every period", async () => {
      vi.setSystemTime(new Date("2026-12-26T09:00:00Z"));
      await v.viewport(PHONE);
      v.render(stats("?month=2026-11"));
      await v.settled();
      const row = notice()!;
      expect(row.textContent).toContain("your 2026 in review");
      // Under the summary, before the rest of the view.
      const summary = v.container.querySelector(".LedgerSummary")!.getBoundingClientRect();
      expect(row.getBoundingClientRect().top).toBeGreaterThanOrEqual(summary.bottom);
      const firstSection = v.container.querySelector(".LedgerStats__section")!;
      expect(row.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        firstSection.getBoundingClientRect().top,
      );
      expect(getComputedStyle(row).borderLeftWidth).toBe("4px");
      // Not opened yet: no quiet button beside share.
      expect(shares()).toEqual(["share today", "share november"]);
      await v.sizes("financial log stats phone · year in review");

      for (const period of ["?week=2026-11-23", "?year=2026"]) {
        v.render(stats(period));
        await v.settled();
        expect(notice(), period).not.toBeNull();
      }
    });

    it("wide: the share buttons stay with the buddy in the aside", async () => {
      vi.setSystemTime(new Date("2026-12-26T09:00:00Z"));
      tracking.yearReview = { "2026": { openedAt: { seconds: 1 } } };
      await v.viewport(WIDE);
      v.render(stats("?month=2026-11"));
      await v.settled();
      const aside = v.container.querySelector(".Ledger__aside")!;
      expect(
        [...aside.querySelectorAll(".Ledger__shares button")].map((b) => b.textContent),
      ).toEqual(["share today", "share november", "2026 in review"]);
      await v.snapshot("financial log stats wide · share buttons");
    });

    it("next January's stats point back at the year just out", async () => {
      vi.setSystemTime(new Date("2027-01-10T09:00:00Z"));
      await v.viewport(PHONE);
      v.render(stats("?month=2027-01"));
      await v.settled();
      expect(notice()!.textContent).toContain("your 2026 in review");
    });

    it("once opened: a quiet button under the share buttons, by the total", async () => {
      vi.setSystemTime(new Date("2026-12-26T09:00:00Z"));
      tracking.yearReview = { "2026": { openedAt: { seconds: 1 } } };
      await v.viewport(PHONE);
      v.render(stats("?month=2026-11"));
      await v.settled();
      expect(notice()).toBeNull();
      expect(shares()).toEqual(["share today", "share november", "2026 in review"]);
      // In the summary's row, one under another, right-aligned.
      const summary = v.container.querySelector(".LedgerSummary")!.getBoundingClientRect();
      const boxes = [...v.container.querySelectorAll(".Ledger__shares button")].map((b) =>
        b.getBoundingClientRect(),
      );
      for (const box of boxes) {
        expect(box.bottom).toBeLessThanOrEqual(summary.bottom);
        expect(box.right).toBe(boxes[0].right);
      }
      expect(boxes[1].top).toBeGreaterThan(boxes[0].bottom);
      await v.sizes("financial log stats phone · year in review, opened");

      v.render(stats("?year=2026"));
      await v.settled();
      expect(shares()).toEqual(["share today", "2026 in review"]);
    });
  });

  it("an upright tablet (820px): one column, no sidebar, nothing off the edge", async () => {
    await v.viewport({ width: 820, height: 1180 });
    v.render(screen());
    await v.settled();
    const c = v.container;
    expect(c.querySelector(".LedgerSidebar")).toBeNull();
    expect(c.querySelector(".Ledger__views")).not.toBeNull();
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(820);
    await v.snapshot("financial log tablet");
  });

  it("at medium width: three columns, total and its share beside the stepper, meter below", async () => {
    await v.viewport(MEDIUM);
    v.render(screen());
    const c = v.container;
    expect(c.querySelector(".LedgerSidebar")).not.toBeNull();
    expect(c.querySelector(".Ledger__views")).toBeNull();
    // The form folds into its bar here too; the breakdown is open in the aside.
    expect(c.querySelector(".EntryForm__bar")).not.toBeNull();
    expect(c.querySelector(".Ledger__aside .Breakdown__list")).not.toBeNull();
    const nav = c.querySelector(".LedgerSummary__nav")!.getBoundingClientRect();
    const total = c.querySelector(".LedgerSummary__total")!.getBoundingClientRect();
    const meter = c.querySelector(".Meter")!.getBoundingClientRect();
    const caption = c.querySelector(".LedgerSummary__caption")!.getBoundingClientRect();
    expect(Math.abs(nav.top + nav.height / 2 - (total.top + total.height / 2))).toBeLessThan(2);
    // The spec's medium row: the total with its share of the budget; the meter goes below
    // on its own, with the budget and the days left under it.
    expect(c.querySelector(".LedgerSummary__total")!.textContent).toContain("55% of budget");
    // "spent" over the total beside the stepper; the aside's breakdown names the month.
    expect(getComputedStyle(c.querySelector(".LedgerSummary__spent")!).display).toBe("block");
    expect(c.querySelector(".Ledger__aside .Disclosure__note")!.textContent).toBe("november");
    expect(meter.top).toBeGreaterThan(total.bottom);
    expect(caption.top).toBeGreaterThanOrEqual(meter.bottom);
    // The percentage is already beside the total, so the caption leaves it out.
    expect(getComputedStyle(c.querySelector(".LedgerSummary__used")!).display).toBe("none");
    await v.snapshot("financial log medium");
  });

  // Over budget, the caption under the meter says so (and by how much); the total's row
  // doesn't say it again.
  it("at medium width, over budget: said once, under the meter", async () => {
    await v.viewport(MEDIUM);
    v.render(screen("entries", OVER_LEDGER));
    const c = v.container;
    await v.settled();
    expect(c.querySelector(".LedgerSummary__share")).toBeNull();
    const budget = c.querySelector(".LedgerSummary__budget--over")!;
    expect(budget.textContent).toMatch(/^over budget by .*4,890/);
    expect(c.querySelector(".LedgerSummary")!.textContent!.match(/over budget/g)).toHaveLength(1);
    await v.snapshot("financial log medium · over budget");
  });

  // The buddy goes when the window narrows past the columns and comes back when it
  // widens; it comes back above the breakdown, not after it.
  it("wide: the buddy stays above the breakdown after the window narrows and widens", async () => {
    await v.viewport(WIDE);
    v.render(screen());
    await v.settled();
    const aside = v.container.querySelector(".Ledger__aside")!;
    const above = () => {
      const buddy = aside.querySelector(".Ledger__buddy");
      const breakdown = aside.querySelector(".Disclosure");
      return !!buddy && !!breakdown && !!(buddy.compareDocumentPosition(breakdown) & 4);
    };
    expect(above()).toBe(true);
    await v.viewport({ width: 900, height: 900 });
    await v.settled();
    await v.viewport(WIDE);
    await v.settled();
    expect(above()).toBe(true);
  });

  it("wide: stepper, total and meter in one row; row actions on hover", async () => {
    await v.viewport(WIDE);
    v.render(screen());
    const c = v.container;
    const total = c.querySelector(".LedgerSummary__total")!.getBoundingClientRect();
    const meter = c.querySelector(".LedgerSummary__meter")!.getBoundingClientRect();
    expect(meter.left).toBeGreaterThan(total.right);
    expect(meter.top).toBeLessThan(total.bottom);
    // Icon buttons, not the phone's ⋯.
    const edit = c.querySelector<HTMLElement>('[aria-label="Edit groceries"]')!;
    expect(getComputedStyle(edit).display).not.toBe("none");
    expect(getComputedStyle(c.querySelector(".EntryList .MenuAnchor")!).display).toBe("none");
    // With a mouse, rows are 36px at least, padding included (tighter than a phone's 44:
    // PR #298 review).
    const rows = [...c.querySelectorAll(".EntryList__row")].map(
      (r) => r.getBoundingClientRect().height,
    );
    expect(Math.min(...rows)).toBe(36);
    // Your rows carry a drag handle in room every row leaves (days with nothing to move
    // past too), so the categories make one column.
    const today = [...c.querySelector(".EntryList__day")!.querySelectorAll(".EntryList__row")];
    expect(today.map((r) => !!r.querySelector(".EntryList__handle"))).toEqual([true, true, false]);
    const lefts = [...c.querySelectorAll(".EntryList__row")].map(
      (r) => r.querySelector(".EntryList__category")!.getBoundingClientRect().left,
    );
    expect(new Set(lefts).size).toBe(1);
    // The category column is narrow so the note gets the room; a long name is one
    // ellipsised line that slides across while its row is hovered.
    const long = [...c.querySelectorAll<HTMLElement>(".EntryList__category .Marquee")].find(
      (m) => m.textContent === "weekend trips with the whole family",
    )!;
    expect(long.scrollWidth).toBeGreaterThan(long.clientWidth);
    expect(getComputedStyle(long).textOverflow).toBe("ellipsis");
    const longRow = long.closest<HTMLElement>(".EntryList__row")!;
    const note = longRow.querySelector(".EntryList__note")!.getBoundingClientRect();
    expect(note.width).toBeGreaterThan(long.getBoundingClientRect().width * 2.5);
    await v.snapshot("financial log wide");
    longRow.dispatchEvent(new MouseEvent("mouseenter"));
    await v.settled();
    expect(long.classList.contains("Marquee--running")).toBe(true);
    longRow.dispatchEvent(new MouseEvent("mouseleave"));
    await v.settled();
  });

  it("category emoji: beside the name on a phone, in the handle's room when wide", async () => {
    await v.viewport(PHONE);
    v.render(screen("entries", EMOJI_LEDGER));
    await v.settled();
    let c = v.container;
    const groceries = () =>
      [...c.querySelectorAll(".EntryList__category")].find((el) =>
        el.textContent?.endsWith("groceries"),
      )!;
    // Phones: just before the name, on its line.
    const emoji = groceries().querySelector(".EntryList__emoji")!.getBoundingClientRect();
    const name = groceries().querySelector(".Marquee")!.getBoundingClientRect();
    expect(emoji.right).toBeLessThanOrEqual(name.left);
    expect(Math.abs(emoji.top + emoji.height / 2 - (name.top + name.height / 2))).toBeLessThan(4);
    // The sublog's emoji takes the square's place.
    expect(c.querySelector(".SublogRow .SublogMark")).toBeNull();
    expect(c.querySelector(".SublogRow__name .EntryList__emoji")!.textContent).toBe("☕");
    await v.sizes("financial log phone · category emoji");

    await v.viewport(WIDE);
    v.render(screen("entries", EMOJI_LEDGER));
    await v.settled();
    c = v.container;
    // Wide, with a mouse: in the handle's room left of the column, so the names (with an
    // emoji or without) still line up.
    const row = groceries().closest(".EntryList__row")!.getBoundingClientRect();
    const wideEmoji = groceries().querySelector(".EntryList__emoji")!.getBoundingClientRect();
    expect(wideEmoji.left).toBe(row.left);
    expect(wideEmoji.right).toBeLessThanOrEqual(groceries().getBoundingClientRect().left + 1);
    const lefts = [...c.querySelectorAll(".EntryList__row .EntryList__category .Marquee")].map(
      (m) => m.getBoundingClientRect().left,
    );
    expect(new Set(lefts).size).toBe(1);
    await v.snapshot("financial log wide · category emoji");
  });

  it("on a phone with money in: +amounts, a net total, income on its own line", async () => {
    await v.viewport(PHONE);
    v.render(screen("entries", CREDITS_LEDGER));
    const c = v.container;
    // The refund comes off spending (40,890 − 1,800; no sublog roll-up in this log);
    // income doesn't count against it.
    expect(c.querySelector(".LedgerSummary__amount")!.textContent).toContain("39,090");
    expect(c.querySelector(".LedgerSummary__income")!.textContent).toBe("income +320,000 JPY");
    const credits = [...c.querySelectorAll(".EntryList__amount--credit")].map((a) => a.textContent);
    expect(credits).toEqual(["+1,800 JPY", "+320,000 JPY"]);
    // Today's subtotal is net of the refund.
    expect(c.querySelector(".SectionLabel--today")!.textContent).toContain("1,340 JPY");
    click(c.querySelector(".EntryForm__bar"));
    await v.settled();
    const form = c.querySelector<HTMLElement>("form.EntryForm")!;
    // No row of its own: the money-in switch shares Add's row.
    const add = form.querySelector(".EntryForm__actions .Button")!.getBoundingClientRect();
    const toggle = form.querySelector(".EntryForm__credit")!.getBoundingClientRect();
    expect(Math.abs(toggle.top - add.top)).toBeLessThan(12);
    click(form.querySelector('.EntryForm__credit [role="switch"]'));
    await v.settled();
    expect(optionsOf(form.querySelector<HTMLElement>("[role=combobox]")!)[0].label).toBe("Income");
    expect(form.scrollWidth).toBeLessThanOrEqual(form.clientWidth);
    await v.sizes("financial log phone · money in");
  });

  it("wide: editing income keeps every control in its one row", async () => {
    await v.viewport(WIDE);
    v.render(screen("entries", CREDITS_LEDGER));
    await v.settled();
    const c = v.container;
    act(() => c.querySelector<HTMLButtonElement>('[aria-label="Edit Income"]')!.click());
    await v.settled();
    const form = c.querySelector(".EntryList__row--editing .EntryForm")!;
    const fields = form.querySelector(".EntryForm__fields")!;
    expect(fields.scrollWidth).toBeLessThanOrEqual(fields.clientWidth);
    const toggle = form.querySelector(".EntryForm__credit")!.getBoundingClientRect();
    const note = form.querySelector(".EntryForm__cell--note")!.getBoundingClientRect();
    expect(toggle.top).toBeLessThan(note.bottom);
    await v.snapshot("financial log wide · editing income");
  });

  it("wide: editing an entry keeps × and save inside it, controls at 30px", async () => {
    await v.viewport(WIDE);
    v.render(screen());
    await v.settled();
    const c = v.container;
    act(() => c.querySelector<HTMLButtonElement>('[aria-label="Edit groceries"]')!.click());
    await v.settled();
    const form = c.querySelector(".EntryList__row--editing .EntryForm")!;
    const box = form.getBoundingClientRect();
    const buttons = [...form.querySelectorAll<HTMLElement>(".EntryForm__actions .Button")];
    // With a mouse, Close is a bare × (still named "Close") at the right of Save; both
    // stay inside the entry.
    expect(buttons.map((b) => b.textContent?.trim())).toEqual(["Save", "×"]);
    expect(buttons[1]).toHaveAttribute("aria-label", "Close");
    for (const b of buttons) expect(b.getBoundingClientRect().right).toBeLessThanOrEqual(box.right);
    expect(form.querySelector(".EntryForm__fields")!.scrollWidth).toBeLessThanOrEqual(
      form.querySelector(".EntryForm__fields")!.clientWidth,
    );
    // Smaller fields, date and buttons: 30px instead of the page's 36.
    expect(buttons[1].getBoundingClientRect().height).toBe(30);
    expect(form.querySelector(".PickerText")!.getBoundingClientRect().height).toBe(30);
    await v.snapshot("financial log wide · editing an entry");
  });

  it("themes in night shift", async () => {
    await v.viewport(WIDE);
    v.night();
    v.render(screen());
    await v.snapshot("financial log wide · night");
  });

  it("inside a sublog with no budget: where its budget is set, no meter", async () => {
    myLogs.ledgers = [LEDGER];
    try {
      await v.viewport(PHONE);
      v.render(
        screen("entries", {
          ...LEDGER,
          id: "l3",
          title: "coffee fund",
          parentLink: { linkId: "k1", categoryId: "coffee", since: "2026-01", linkedBy: "u1" },
          categories: [{ id: "coffee", name: "coffee", order: 0 }],
          monthlyBudget: undefined,
        } as unknown as LedgerType),
      );
      const c = v.container;
      expect(c.querySelector(".LedgerSummary__compare")!.textContent).toBe(
        "no budget here · household sets it",
      );
      expect(c.querySelector(".LedgerSummary__cta")).toBeNull();
      expect(c.querySelector(".Meter")).toBeNull();
      await v.snapshot("financial log phone · sublog without a budget");
    } finally {
      myLogs.ledgers = [];
    }
  });

  it("an empty month: nothing spent yet, a way to set a budget", async () => {
    await v.viewport(PHONE);
    v.render(
      screen("entries", {
        ...LEDGER,
        id: "l2",
        memberUids: ["u1"],
        max_participants: 1,
        categories: LEDGER.categories!.map(({ budget: _b, ...c }) => c),
        monthlyBudget: undefined,
      } as unknown as LedgerType),
    );
    expect(v.container.querySelector(".LedgerSummary__nothing")).not.toBeNull();
    expect(v.container.querySelector(".LedgerSummary__cta")).not.toBeNull();
    expect(v.container.querySelector(".Breakdown")).toBeNull();
    await v.snapshot("financial log phone · empty");
  });

  it("on a phone, search: matches from every month, under each month's name", async () => {
    await v.viewport(PHONE);
    v.render(screen("search", LEDGER, "?q=coffee"));
    const c = v.container;
    await v.settled();
    // search is the toggle's third view.
    expect(c.querySelector('.Segmented [aria-current="page"]')?.textContent).toBe("search");
    expect(c.querySelector<HTMLInputElement>(".LedgerSearch__box input")!.value).toBe("coffee");
    const months = Array.from(c.querySelectorAll(".LedgerSearch__monthName")).map(
      (h) => h.textContent,
    );
    expect(months.length).toBeGreaterThanOrEqual(2);
    expect(c.querySelector(".LedgerSearch__count")!.textContent).toMatch(
      /^\d+ entr(y|ies) · spent/,
    );
    const body = c.querySelector(".Ledger__body")!;
    expect(body.scrollWidth).toBe(body.clientWidth);
    await v.sizes("financial log search phone");
  });

  it("on a phone, search before typing", async () => {
    await v.viewport(PHONE);
    v.render(screen("search"));
    const c = v.container;
    expect(c.querySelector(".Ledger__empty")!.textContent).toContain("Every month of this log");
    // No dates to narrow before there's a search.
    expect(c.querySelector(".LedgerSearch__period")).toBeNull();
    // Advanced search starts folded.
    expect(c.querySelector(".LedgerSearch__advanced .Disclosure__content")).toHaveProperty(
      "hidden",
      true,
    );
    await v.snapshot("financial log search phone · empty");
  });

  it("on a phone, search with operators: OR, a phrase and an exclusion", async () => {
    await v.viewport(PHONE);
    v.render(
      screen("search", LEDGER, `?q=${encodeURIComponent('"coffee beans" OR coffee -cake')}`),
    );
    const c = v.container;
    await v.settled();
    const notes = Array.from(c.querySelectorAll(".LedgerSearch__month")).map((m) => m.textContent);
    expect(notes.join(" ")).toContain("coffee beans");
    expect(notes.join(" ")).not.toContain("coffee and cake");
    expect(c.querySelector(".LedgerSearch__count")!.textContent).toMatch(/^\d+ entr(y|ies)/);
    await v.snapshot("financial log search phone · operators");
  });

  it("on a phone, search narrowed to a year: ‹ 2025 › and only its months", async () => {
    await v.viewport(PHONE);
    v.render(screen("search", LEDGER, "?q=coffee&in=2025"));
    const c = v.container;
    await v.settled();
    expect(c.querySelector('.LedgerSearch__period [aria-pressed="true"]')?.textContent).toBe(
      "year",
    );
    expect(c.querySelector(".LedgerSearch__period .PeriodNav__label")?.textContent).toBe("2025");
    const months = Array.from(c.querySelectorAll(".LedgerSearch__monthName")).map(
      (h) => h.textContent ?? "",
    );
    expect(months.length).toBeGreaterThan(0);
    expect(months.every((m) => m.includes("2025"))).toBe(true);
    const body = c.querySelector(".Ledger__body")!;
    expect(body.scrollWidth).toBe(body.clientWidth);
    await v.sizes("financial log search phone · a year");
  });

  it("on a phone, a category with nothing typed: all of it, every month", async () => {
    await v.viewport(PHONE);
    v.render(screen("search", LEDGER, "?cat=dining"));
    const c = v.container;
    await v.settled();
    expect(c.querySelector(".LedgerSearch__category .Select__button")?.textContent).toContain(
      "dining out",
    );
    const notes = Array.from(c.querySelectorAll(".LedgerSearch__month")).map((m) => m.textContent);
    expect(notes.join(" ")).toContain("coffee at the station");
    expect(notes.join(" ")).not.toContain("coffee beans");
    // A category is a search: the dates show to narrow it.
    expect(c.querySelector(".LedgerSearch__period")).not.toBeNull();
    const body = c.querySelector(".Ledger__body")!;
    expect(body.scrollWidth).toBe(body.clientWidth);
    await v.sizes("financial log search phone · a category");
  });

  it("from tablets up, the category sits on the search line", async () => {
    await v.viewport(MEDIUM);
    v.render(screen("search", LEDGER, "?q=coffee&cat=groceries"));
    const c = v.container;
    await v.settled();
    const box = c.querySelector(".LedgerSearch__box")!.getBoundingClientRect();
    const select = c.querySelector(".LedgerSearch__category .Select")!.getBoundingClientRect();
    // Beside the search line, not under it, and only as wide as a category name needs.
    expect(Math.abs(select.top - box.top)).toBeLessThan(4);
    expect(select.width).toBeLessThan(box.width);
    const body = c.querySelector(".Ledger__body")!;
    expect(body.scrollWidth).toBe(body.clientWidth);
    await v.snapshot("financial log search medium · a category");
  });

  it("on a phone, words in a category: only its matches", async () => {
    await v.viewport(PHONE);
    v.render(screen("search", LEDGER, "?q=coffee&cat=groceries"));
    const c = v.container;
    await v.settled();
    const notes = Array.from(c.querySelectorAll(".LedgerSearch__month")).map((m) => m.textContent);
    expect(notes.join(" ")).toContain("coffee beans");
    expect(notes.join(" ")).not.toContain("coffee and cake");
    await v.snapshot("financial log search phone · words in a category");
  });

  it("on a phone, nothing in a category says where it looked", async () => {
    await v.viewport(PHONE);
    v.render(screen("search", LEDGER, "?q=zzz&cat=transit&in=2025"));
    const c = v.container;
    await v.settled();
    expect(c.querySelector(".Ledger__empty")!.textContent).toBe(
      "Nothing matches “zzz” in transit in 2025.",
    );
  });

  it("on a phone, search between two dates", async () => {
    await v.viewport(PHONE);
    v.render(screen("search", LEDGER, "?q=coffee&from=2026-10-01&to=2026-10-31"));
    const c = v.container;
    await v.settled();
    const days = Array.from(c.querySelectorAll<HTMLInputElement>(".LedgerSearch__range input"));
    expect(days.map((d) => d.value)).toEqual(["2026-10-01", "2026-10-31"]);
    const months = Array.from(c.querySelectorAll(".LedgerSearch__monthName")).map(
      (h) => h.textContent ?? "",
    );
    expect(months).toHaveLength(1);
    const body = c.querySelector(".Ledger__body")!;
    expect(body.scrollWidth).toBe(body.clientWidth);
    await v.sizes("financial log search phone · dates");
  });

  it("on a phone, advanced search: the typed search read into four boxes", async () => {
    await v.viewport(PHONE);
    v.render(screen("search", LEDGER, `?q=${encodeURIComponent("coffee (beans OR cake) -kai")}`));
    const c = v.container;
    await v.settled();
    c.querySelector<HTMLButtonElement>(".LedgerSearch__advanced .Disclosure__toggle")!.click();
    await v.settled();
    const boxes = Array.from(c.querySelectorAll<HTMLInputElement>(".LedgerSearch__form input"));
    expect(boxes.map((b) => b.value)).toEqual(["coffee", "", "beans cake", "kai"]);
    expect(c.querySelector(".LedgerSearch__form")!.textContent).toContain(
      "These work typed straight into the search too",
    );
    const body = c.querySelector(".Ledger__body")!;
    expect(body.scrollWidth).toBe(body.clientWidth);
    await v.sizes("financial log search phone · advanced");
    // Folded again, so later scenes start as a first visit would.
    localStorage.removeItem("ML__disclosures");
  });

  it("wide, search: the sidebar's third view, no period picked", async () => {
    await v.viewport(WIDE);
    v.render(screen("search", LEDGER, "?q=coffee"));
    const c = v.container;
    await v.settled();
    const current = c.querySelectorAll(".LedgerSidebar [aria-current]");
    expect(Array.from(current).map((a) => a.textContent)).toEqual(["search"]);
    await v.snapshot("financial log search wide");
  });
});
