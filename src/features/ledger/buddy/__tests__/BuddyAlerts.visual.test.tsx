import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { MemoryRouter } from "react-router-dom";

// The budget buddy's banner under the title bar: a find row and month-review cards.
vi.mock("@/config/firebase-config", () => ({
  auth: { currentUser: null },
  db: {},
  storage: {},
  functions: {},
  analytics: null,
}));

// The 2nd: last month's review is due, and "ask me tomorrow" still offered.
const NOW = new Date("2026-12-02T09:00:00+09:00");

vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({
    user: { id: "me", userId: "uid-me", timezone: "Asia/Tokyo", displayName: "nao" },
    isLoading: false,
  }),
}));
const fixtures = vi.hoisted(() => ({ finds: [] as unknown[] }));
vi.mock("@/features/ledger/buddy/knickknacks/useUnseenFinds", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/ledger/buddy/knickknacks/useUnseenFinds")>()),
  useUnseenFinds: () => fixtures.finds,
  markFindSeen: async () => {},
}));
vi.mock("@/hooks/useMonthReview", () => ({
  useMonthReview: (_u: string, _l: string, month: string | null) => ({
    state: null,
    isLoaded: !!month,
  }),
  saveMonthReview: async () => {},
}));
vi.mock("@/hooks/useLedgerMonths", () => ({
  useLedgerMonths: ({ from }: { from: string }) => ({
    isSuccess: true,
    byMonth: { [from]: { month: from, entryCount: 12 } },
  }),
}));

import BuddyAlerts from "../BuddyAlerts";
import { PHONE, useVisualHarness } from "@/test/visual";

const WIDE = { width: 1440, height: 900 };
const stamp = (ms: number) => ({ toMillis: () => ms, toDate: () => new Date(ms) });

const LOGS = [
  { id: "personal", title: "my spending" },
  { id: "household", title: "household" },
];

const banner = (scope: "home" | "log") => (
  <MemoryRouter>
    <div style={{ padding: "8px 12px" }}>
      <BuddyAlerts ledgers={scope === "home" ? LOGS : [LOGS[0]]} scope={scope} />
    </div>
  </MemoryRouter>
);

describe("buddy banner (visual)", () => {
  const v = useVisualHarness();

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    fixtures.finds = [
      { id: "f1", item: "persimmon", ledgerId: "personal", foundAt: stamp(1), seenAt: null },
      { id: "f2", item: "heart_leaf", ledgerId: null, foundAt: stamp(2), seenAt: null },
    ];
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("home on a phone: a row for the finds, then a review card per log, each named", async () => {
    await v.viewport(PHONE);
    v.render(banner("home"));
    await v.settled();
    const c = v.container;
    expect(c.querySelector(".BuddyAlerts__find")!.textContent).toContain("2 things");
    const cards = [...c.querySelectorAll(".BuddyAlerts__review")];
    expect(cards.map((card) => card.querySelector(".BuddyAlerts__log")?.textContent)).toEqual([
      "my spending: ",
      "household: ",
    ]);
    await v.sizes("buddy banner home");
  });

  it("a log's page, wide: its own find and its review, unnamed", async () => {
    await v.viewport(WIDE);
    v.render(banner("log"));
    await v.settled();
    const c = v.container;
    expect(c.querySelector(".BuddyAlerts__find")!.textContent).toContain("something");
    expect(c.querySelectorAll(".BuddyAlerts__review")).toHaveLength(1);
    expect(c.querySelector(".BuddyAlerts__log")).toBeNull();
    await v.snapshot("buddy banner log wide");
  });
});
