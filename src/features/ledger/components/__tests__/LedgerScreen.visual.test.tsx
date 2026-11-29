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
vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({
    user: {
      id: "doc-u1",
      userId: "u1",
      displayName: "Momo",
      timezone: "UTC",
      tutorials: { ledgerTours: { l1: true, l2: true }, sublogIntro: true },
    },
  }),
}));
vi.mock("@/hooks/useUserQuery", () => ({
  recordLedgerTour: async () => {},
  updateUserFields: async () => {},
}));
vi.mock("@/hooks/useGetMyLedgers", () => ({ useGetMyLedgers: () => ({ ledgers: [] }) }));
vi.mock("@/hooks/useGetLedgerEntries", () => ({
  useGetLedgerEntries: ({ ledgerId }: { ledgerId: string }) => ({
    entries: ledgerId === "l1" ? ENTRIES : [],
    isLoading: false,
    isError: false,
  }),
}));
vi.mock("@/hooks/useLedgerRollups", () => ({
  useLedgerRollups: () => ({ rollups: [], isLoading: false, isError: false }),
}));
vi.mock("@/hooks/useLedgerEntryQuery", () => {
  const mutation = { mutate: async () => {}, isLoading: false };
  return {
    useLedgerEntryQuery: () => ({ addEntry: mutation, editEntry: mutation, deleteEntry: mutation }),
  };
});
vi.mock("@/hooks/useLedgerCategoryQuery", () => ({
  useLedgerCategoryQuery: () => ({
    saveCategoryOps: { mutate: async () => {} },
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
vi.mock("@/hooks/useMonthReview", () => ({
  useMonthReview: () => ({ review: null, isLoading: false }),
  saveMonthReview: async () => {},
}));
vi.mock("@/hooks/useLedgerSchedules", () => ({ useLedgerSchedules: () => ({ schedules: [] }) }));
// The buddy reads and writes its month review; here it's only its face.
vi.mock("@/features/ledger/buddy/BudgetBuddy", () => ({
  BudgetBuddy: () => <button className="BudgetBuddy BudgetBuddy--happy">ฅ^•ω•^ฅ</button>,
}));
// The no-spend check reads the log's no-spend days (S14 restyles it).
vi.mock("@/features/ledger/noSpend/NoSpendDay", () => ({ NoSpendDay: () => null }));
vi.mock("@/features/logActions/LogActionsModal", () => ({ default: () => null }));
vi.mock("@/features/ledger/import/ImportModal", () => ({ default: () => null }));
vi.mock("@/features/ledger/sublogs/SublogIntro", () => ({ default: () => null }));
vi.mock("@/features/ledger/sublogs/SublogSection", () => ({ default: () => null }));
vi.mock("@/features/share/ShareCardModal", () => ({ default: () => null }));
vi.mock("@/features/invites/FriendPicker", () => ({ default: () => null }));

import { Ledger } from "../Ledger";
import { LedgerStatsView } from "../LedgerStatsView";
import { PHONE, useVisualHarness } from "@/test/visual";
// The charts' styles load with the app (the social summary's stylesheet), not with them.
import "@/features/moneylog/components/LogsSummary/styles.scss";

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

const screen = (view: "entries" | "stats" = "entries", ledger = LEDGER) => (
  <MemoryRouter initialEntries={[`/l/${ledger.id}${view === "stats" ? "/stats" : ""}`]}>
    {view === "entries" ? <Ledger ledger={ledger} /> : <LedgerStatsView ledger={ledger} />}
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
    expect(c.querySelector(".LedgerSummary__amount")!.textContent).toContain("40,890");
    expect(c.querySelector(".LedgerSummary__days")!.textContent).toBe("5 days left");
    // The form folds; the breakdown starts folded.
    expect(c.querySelector(".EntryForm__bar")).not.toBeNull();
    expect(c.querySelector(".Breakdown__list")).toBeNull();
    // One black bar: today's.
    expect(c.querySelectorAll(".SectionLabel--today")).toHaveLength(1);
    await v.sizes("financial log phone");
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
    expect(document.querySelectorAll('[role="menuitem"]')).toHaveLength(2);
    await v.snapshot("financial log phone · row menu");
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
    expect(c.querySelector(".LedgerSummary__amount")!.textContent).toContain("40,890");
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
    const tracks = [...c.querySelectorAll(".LedgerStats__shares__track")].map(
      (t) => t.getBoundingClientRect().width,
    );
    expect(new Set(tracks).size).toBe(1);
    // Insights fold away on phones.
    expect(c.querySelector(".StatsInsights .Disclosure__toggle")!.textContent).toContain(
      "[+] insights",
    );
    await v.sizes("financial log stats phone");
  });

  it("stats at medium width: insights open in the aside", async () => {
    await v.viewport(MEDIUM);
    v.render(screen("stats"));
    expect(v.container.querySelector(".Ledger__aside .StatsInsights__list")).not.toBeNull();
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
    await v.snapshot("financial log stats wide");
  });

  it("a quarter: the same summary and sections, month by month", async () => {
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

  it("at medium width: three columns, total and its share beside the stepper, meter below", async () => {
    await v.viewport(MEDIUM);
    v.render(screen());
    const c = v.container;
    expect(c.querySelector(".LedgerSidebar")).not.toBeNull();
    expect(c.querySelector(".Ledger__views")).toBeNull();
    // The form stays open; the breakdown is open in the aside, under the buddy.
    expect(c.querySelector("form.EntryForm")).not.toBeNull();
    expect(c.querySelector(".Ledger__aside .Breakdown__list")).not.toBeNull();
    const nav = c.querySelector(".LedgerSummary__nav")!.getBoundingClientRect();
    const total = c.querySelector(".LedgerSummary__total")!.getBoundingClientRect();
    const meter = c.querySelector(".Meter")!.getBoundingClientRect();
    const caption = c.querySelector(".LedgerSummary__caption")!.getBoundingClientRect();
    expect(Math.abs(nav.top + nav.height / 2 - (total.top + total.height / 2))).toBeLessThan(2);
    // The spec's medium row: the total with its share of the budget; the meter goes below
    // on its own, with the budget and the days left under it.
    expect(c.querySelector(".LedgerSummary__total")!.textContent).toContain("52% of budget");
    expect(meter.top).toBeGreaterThan(total.bottom);
    expect(caption.top).toBeGreaterThanOrEqual(meter.bottom);
    // The percentage is already beside the total, so the caption leaves it out.
    expect(getComputedStyle(c.querySelector(".LedgerSummary__used")!).display).toBe("none");
    await v.snapshot("financial log medium");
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
    // Rows are 44px at least, padding included (the boards' min-height).
    const rows = [...c.querySelectorAll(".EntryList__row")].map(
      (r) => r.getBoundingClientRect().height,
    );
    expect(Math.min(...rows)).toBe(44);
    await v.snapshot("financial log wide");
  });

  it("themes in night shift", async () => {
    await v.viewport(WIDE);
    v.night();
    v.render(screen());
    await v.snapshot("financial log wide · night");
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
});
