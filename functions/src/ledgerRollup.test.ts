import { describe, it, expect } from "vite-plus/test";
import {
  aggregateMonth,
  INCOME_CATEGORY,
  ONE_OFF_LINE,
  SUBLOG_FIXED_LINE,
  withoutFixedCosts,
} from "./ledgerAggregate";
import {
  addLinkedCategory,
  countedUids,
  hasSublogCategories,
  latestCurrentMonth,
  LinkableLedger,
  linkedCategoryName,
  markCategoryUnlinked,
  MAX_LEDGER_CATEGORIES,
  mergeRollups,
  monthsSince,
  newlyCountedUids,
  parseLinkRequest,
  parseUnlinkRequest,
  planLinkCleanup,
  rollupDocId,
  isStaleRollup,
  rollupFor,
  sublogFixedChanged,
  sublogCountedNotificationId,
  validateLink,
} from "./ledgerRollup";

const e = (
  amount: number,
  currency: string,
  categoryId: string,
  authorUid: string,
  date: string,
) => ({
  amount,
  currency,
  categoryId,
  authorUid,
  date,
});

describe("rollupFor", () => {
  it("counts only entries by parent members, all under the linked category", () => {
    const r = rollupFor(
      [
        e(40, "CAD", "software", "alice", "2026-11-03"),
        e(2, "CAD", "supplies", "alice", "2026-11-03"),
        e(100, "CAD", "travel", "sam", "2026-11-03"),
        e(5, "USD", "travel", "alice", "2026-11-09"),
      ],
      ["alice", "jo"],
      "sublog-biz",
    );
    expect(r).toEqual({
      entryCount: 3,
      totals: { CAD: 42, USD: 5 },
      byCategory: { "sublog-biz": { CAD: 42, USD: 5 } },
      byMember: { alice: { CAD: 42, USD: 5 } },
      byDay: { "03": { CAD: 42 }, "09": { USD: 5 } },
      countByDay: { "03": 2, "09": 1 },
      names: {},
      fixedSplit: true,
    });
  });

  it("rolls up parent members' shares of split costs, whoever logged them", () => {
    const shared = (parts: Record<string, number>) => ({ split: { parts, mode: "equal" } });
    const r = rollupFor(
      [
        // Sam (not in the parent) paid for dinner with Alice: Alice's half rolls up.
        { ...e(100, "CAD", "food", "sam", "2026-11-03"), ...shared({ sam: 1, alice: 1 }) },
        // Alice paid for both: only her half.
        { ...e(40, "CAD", "food", "alice", "2026-11-04"), ...shared({ sam: 1, alice: 1 }) },
        // Nothing of Alice's: not counted.
        { ...e(9, "CAD", "food", "sam", "2026-11-05"), ...shared({ sam: 1 }) },
      ],
      ["alice"],
      "sublog-trip",
    );
    expect(r.totals).toEqual({ CAD: 70 });
    expect(r.byMember).toEqual({ alice: { CAD: 70 } });
    expect(r.byDay).toEqual({ "03": { CAD: 50 }, "04": { CAD: 20 } });
    expect(r.countByDay).toEqual({ "03": 1, "04": 1 });
  });

  it("keeps the counted authors' names", () => {
    const r = rollupFor(
      [
        { ...e(1, "CAD", "a", "alice", "2026-11-01"), authorName: "Alice" },
        { ...e(1, "CAD", "a", "sam", "2026-11-01"), authorName: "Sam" },
      ],
      ["alice"],
      "x",
    );
    expect(r.names).toEqual({ alice: "Alice" });
  });

  it("is empty when no author is in the parent", () => {
    const r = rollupFor([e(10, "CAD", "a", "sam", "2026-11-01")], ["alice"], "x");
    expect(r.entryCount).toBe(0);
    expect(r.countByDay).toEqual({});
  });

  it("leaves malformed entries out of the day counts too", () => {
    const r = rollupFor(
      [e(10, "CAD", "a", "alice", "2026-11-01"), e(-1, "CAD", "a", "alice", "2026-11-01")],
      ["alice"],
      "x",
    );
    expect(r.countByDay).toEqual({ "01": 1 });
  });
});

describe("rollupFor with credits", () => {
  it("nets a sublog's refunds into the parent category and leaves its income behind", () => {
    const r = rollupFor(
      [
        e(40, "CAD", "software", "alice", "2026-11-03"),
        { ...e(10, "CAD", "software", "alice", "2026-11-04"), kind: "credit" },
        { ...e(900, "CAD", INCOME_CATEGORY, "alice", "2026-11-05"), kind: "credit" },
      ],
      ["alice"],
      "sublog-biz",
    );
    expect(r.totals).toEqual({ CAD: 30 });
    expect(r.byCategory).toEqual({ "sublog-biz": { CAD: 30 } });
    expect(r.income).toBeUndefined();
    expect(r.entryCount).toBe(2);
  });
});

describe("mergeRollups keeps income", () => {
  it("carries the parent's own income through", () => {
    const own = aggregateMonth([
      { ...e(900, "CAD", INCOME_CATEGORY, "alice", "2026-11-05"), kind: "credit" },
    ]);
    expect(mergeRollups(own, []).income).toEqual({ CAD: 900 });
  });
});

describe("mergeRollups", () => {
  it("adds roll-ups per currency and counts their entries apart", () => {
    const own = aggregateMonth([
      e(1450, "CAD", "housing", "alice", "2026-11-01"),
      e(12, "CAD", "transport", "jo", "2026-11-03"),
    ]);
    const merged = mergeRollups(own, [
      {
        categoryId: "sublog-biz",
        ...rollupFor([e(42, "CAD", "s", "alice", "2026-11-03")], ["alice"], "sublog-biz"),
      },
      {
        categoryId: "sublog-bali",
        ...rollupFor([e(5000, "JPY", "f", "jo", "2026-11-03")], ["jo"], "sublog-bali"),
      },
    ]);
    expect(merged.entryCount).toBe(2);
    expect(merged.rolledUp).toEqual({ "sublog-biz": 1, "sublog-bali": 1 });
    expect(merged.totals).toEqual({ CAD: 1504, JPY: 5000 });
    expect(merged.byCategory["sublog-biz"]).toEqual({ CAD: 42 });
    expect(merged.byMember).toEqual({ alice: { CAD: 1492 }, jo: { CAD: 12, JPY: 5000 } });
    expect(merged.byDay["03"]).toEqual({ CAD: 54, JPY: 5000 });
    // Each roll-up's days sit under its line, beside the parent's own categories.
    expect(merged.byDayCategory).toEqual({
      "01": { housing: { CAD: 1450 } },
      "03": {
        transport: { CAD: 12 },
        "sublog-biz": { CAD: 42 },
        "sublog-bali": { JPY: 5000 },
      },
    });
  });

  it("stores no day split on a roll-up: its days are all one line", () => {
    const rollup = rollupFor([e(42, "CAD", "s", "alice", "2026-11-03")], ["alice"], "sublog-biz");
    expect(rollup).not.toHaveProperty("byDayCategory");
  });

  it("doesn't change the own aggregate it was given", () => {
    const own = aggregateMonth([e(10, "CAD", "food", "alice", "2026-11-01")]);
    mergeRollups(own, [
      { categoryId: "c", ...rollupFor([e(1, "CAD", "x", "alice", "2026-11-01")], ["alice"], "c") },
    ]);
    expect(own.totals).toEqual({ CAD: 10 });
    expect(own.byDay["01"]).toEqual({ CAD: 10 });
    expect(own.byDayCategory).toEqual({ "01": { food: { CAD: 10 } } });
  });

  it("skips empty roll-ups", () => {
    const merged = mergeRollups(aggregateMonth([]), [
      { categoryId: "c", ...rollupFor([], ["a"], "c") },
    ]);
    expect(merged.rolledUp).toEqual({});
    expect(merged.totals).toEqual({});
  });
});

describe("validateLink", () => {
  const ledger = (over: Partial<LinkableLedger>): LinkableLedger => ({
    id: "x",
    memberUids: ["alice"],
    categories: [{ id: "food", name: "food", order: 0 }],
    ...over,
  });
  const parent = ledger({ id: "personal-alice" });
  const child = ledger({ id: "biz" });

  it("allows a member of both to link", () => {
    expect(validateLink({ parent, child, callerUid: "alice" })).toBeNull();
  });

  it("needs the caller in both logs", () => {
    expect(
      validateLink({
        parent,
        child: ledger({ id: "biz", memberUids: ["sam"] }),
        callerUid: "alice",
      }),
    ).toBe("not-member");
  });

  it("refuses a log linking to itself", () => {
    expect(validateLink({ parent: child, child, callerUid: "alice" })).toBe("same-log");
  });

  it("never makes a personal log a sublog", () => {
    expect(
      validateLink({ parent: ledger({ id: "home" }), child: parent, callerUid: "alice" }),
    ).toBe("personal-child");
  });

  it("keeps it to one level", () => {
    const linked = { linkId: "L1", categoryId: "c", since: "2026-11", linkedBy: "alice" };
    expect(
      validateLink({
        parent,
        child: ledger({ id: "biz", parentLink: linked }),
        callerUid: "alice",
      }),
    ).toBe("child-already-linked");
    const aParent = ledger({
      id: "biz",
      categories: [{ id: "c", name: "c", order: 0, sublog: { linkId: "L2" } }],
    });
    expect(validateLink({ parent, child: aParent, callerUid: "alice" })).toBe("child-is-parent");
    expect(
      validateLink({
        parent: ledger({ id: "home", parentLink: linked }),
        child,
        callerUid: "alice",
      }),
    ).toBe("parent-is-sublog");
  });

  it("lets a log whose links have all ended become a sublog", () => {
    const former = ledger({
      id: "biz",
      categories: [{ id: "c", name: "c", order: 0, sublog: { linkId: "L2", unlinkedAt: 1 } }],
    });
    expect(validateLink({ parent, child: former, callerUid: "alice" })).toBeNull();
  });

  it("refuses while either log is being deleted, or when the parent is full", () => {
    expect(
      validateLink({ parent, child: ledger({ id: "biz", deleting: true }), callerUid: "alice" }),
    ).toBe("deleting");
    const full = ledger({
      id: "home",
      categories: Array.from({ length: MAX_LEDGER_CATEGORIES }, (_, i) => ({
        id: `c${i}`,
        name: `c${i}`,
        order: i,
      })),
    });
    expect(validateLink({ parent: full, child, callerUid: "alice" })).toBe("too-many-categories");
  });
});

describe("linked category", () => {
  it("is named after the child unless a name was given, within the name limit", () => {
    expect(linkedCategoryName(undefined, "bali 2026")).toBe("bali 2026");
    expect(linkedCategoryName("  trip ", "bali 2026")).toBe("trip");
    expect(linkedCategoryName("", "")).toBe("sublog");
    expect(linkedCategoryName("a".repeat(30), "x")).toHaveLength(20);
  });

  it("goes at the end of the active list, before archived ones, under the link's id", () => {
    const { categories, categoryId } = addLinkedCategory(
      [
        { id: "food", name: "food", order: 0 },
        { id: "old", name: "old", order: 1, archived: true },
        { id: "rent", name: "rent", order: 2 },
      ],
      { linkId: "Lk9", name: "business", linkedAt: 1 },
    );
    expect(categoryId).toBe("sublog-Lk9");
    expect(categories.map((c) => [c.id, c.order])).toEqual([
      ["food", 0],
      ["rent", 1],
      ["sublog-Lk9", 2],
      ["old", 3],
    ]);
    // The marker names the link, never the sublog's ledger.
    expect(categories[2].sublog).toEqual({ linkId: "Lk9", linkedAt: 1 });
  });

  it("marks only that link's line as ended", () => {
    const out = markCategoryUnlinked(
      [
        { id: "a", name: "a", order: 0, sublog: { linkId: "L1", unlinkedAt: 1 } },
        { id: "b", name: "b", order: 1, sublog: { linkId: "L1" } },
        { id: "c", name: "c", order: 2, sublog: { linkId: "L2" } },
      ],
      "L1",
      9,
    );
    expect(out.map((c) => c.sublog?.unlinkedAt)).toEqual([1, 9, undefined]);
    expect(hasSublogCategories(out)).toBe(true);
    expect(hasSublogCategories([{ id: "food" }])).toBe(false);
  });
});

describe("helpers", () => {
  it("lists the months a link covers, in order", () => {
    expect(monthsSince(["2026-12", "2026-09", "2026-11", "junk"], "2026-11")).toEqual([
      "2026-11",
      "2026-12",
    ]);
  });

  it("ids roll-ups by month then link", () => {
    expect(rollupDocId("2026-11", "L1")).toBe("2026-11__L1");
  });

  it("keeps months up to the latest 'now' on Earth, so only truly future ones drop", () => {
    // 20:00 UTC on 30 Nov is already 1 Dec at UTC+14.
    expect(latestCurrentMonth(Date.UTC(2026, 10, 30, 20))).toBe("2026-12");
    expect(latestCurrentMonth(Date.UTC(2026, 10, 15, 12))).toBe("2026-11");
  });

  it("parses an unlink request by link id", () => {
    expect(parseUnlinkRequest({ linkId: "AbC123" })).toEqual({ linkId: "AbC123" });
    expect(parseUnlinkRequest({ linkId: "../x" })).toBeNull();
    expect(parseUnlinkRequest({ childId: "c" })).toBeNull();
  });

  it("parses a link request", () => {
    expect(parseLinkRequest({ childId: "c", parentId: "p", since: "2026-11" })).toEqual({
      childId: "c",
      parentId: "p",
      since: "2026-11",
    });
    expect(
      parseLinkRequest({ childId: "c", parentId: "p", since: "2026-11", name: "trip" })?.name,
    ).toBe("trip");
    expect(parseLinkRequest({ childId: "c", parentId: "p", since: "nov" })).toBeNull();
    expect(parseLinkRequest({ childId: "c", parentId: "p", since: "2026-11", name: 3 })).toBeNull();
    expect(parseLinkRequest(null)).toBeNull();
  });
});

describe("who counts", () => {
  it("is the people in both logs", () => {
    expect(countedUids(["alice", "sam", "kai", "sam"], ["alice", "sam", "jo"])).toEqual([
      "alice",
      "sam",
    ]);
    expect(countedUids(undefined, ["alice"])).toEqual([]);
  });

  it("finds who a join starts counting, on either side", () => {
    // Jo joins the sublog; Jo was already in the parent.
    expect(
      newlyCountedUids(
        { child: ["alice"], parent: ["alice", "jo"] },
        { child: ["alice", "jo"], parent: ["alice", "jo"] },
      ),
    ).toEqual(["jo"]);
    // Sam joins the parent; Sam was already in the sublog.
    expect(
      newlyCountedUids(
        { child: ["alice", "sam"], parent: ["alice"] },
        { child: ["alice", "sam"], parent: ["alice", "sam"] },
      ),
    ).toEqual(["sam"]);
    // Someone who's only in one log isn't counted.
    expect(
      newlyCountedUids(
        { child: ["alice"], parent: ["alice"] },
        { child: ["alice", "kai"], parent: ["alice"] },
      ),
    ).toEqual([]);
  });

  it("ids the notification by link, so a new link is a new notice", () => {
    expect(sublogCountedNotificationId("L1")).toBe("sublog_counted_L1");
  });
});

describe("planLinkCleanup", () => {
  it("keeps months up to the horizon and drops later roll-ups", () => {
    expect(
      planLinkCleanup({
        rollupMonths: ["2026-10", "2026-11", "2026-12", "2027-01"],
        entryMonths: [],
        since: "2026-01",
        horizon: "2026-11",
      }),
    ).toEqual({ keep: ["2026-10", "2026-11"], drop: ["2026-12", "2027-01"] });
  });

  it("keeps a month whose first roll-up was still pending", () => {
    expect(
      planLinkCleanup({
        rollupMonths: ["2026-10"],
        entryMonths: ["2026-09", "2026-10", "2026-11", "2026-12"],
        since: "2026-10",
        horizon: "2026-11",
      }),
    ).toEqual({ keep: ["2026-10", "2026-11"], drop: [] });
  });
});

describe("one-offs in roll-ups", () => {
  it("stay one-offs in the parent, under the one-off line on their days", () => {
    const own = aggregateMonth([{ ...e(300, "CAD", "food", "alice", "2026-11-03"), oneOff: true }]);
    const rollup = rollupFor(
      [
        e(42, "CAD", "s", "alice", "2026-11-03"),
        { ...e(900, "CAD", "s", "alice", "2026-11-03"), oneOff: true },
      ],
      ["alice"],
      "sublog-biz",
    );
    expect(rollup.oneOffByDay).toEqual({ "03": { CAD: 900 } });
    expect(rollup.oneOffByMember).toEqual({ alice: { CAD: 900 } });
    expect(rollup.oneOffByCategory).toEqual({ "sublog-biz": { CAD: 900 } });
    const merged = mergeRollups(own, [{ categoryId: "sublog-biz", ...rollup }]);
    expect(merged.oneOffByCategory).toEqual({ food: { CAD: 300 }, "sublog-biz": { CAD: 900 } });
    expect(merged.byCategory["sublog-biz"]).toEqual({ CAD: 942 });
    expect(merged.byDayCategory).toEqual({
      "03": { "sublog-biz": { CAD: 42 }, [ONE_OFF_LINE]: { CAD: 1200 } },
    });
    // The parent's own figures are copied, not shared.
    expect(own.oneOffByCategory).toEqual({ food: { CAD: 300 } });
  });

  it("leave a roll-up without any as it was", () => {
    const rollup = rollupFor([e(42, "CAD", "s", "alice", "2026-11-03")], ["alice"], "sublog-biz");
    expect(rollup.oneOffByDay).toBeUndefined();
    expect(rollup.oneOffByMember).toBeUndefined();
    expect(rollup.oneOffByCategory).toBeUndefined();
  });
});

describe("fixed costs in roll-ups", () => {
  const entries = [
    e(1200, "CAD", "rent", "alice", "2026-11-01"),
    { ...e(50, "CAD", "rent", "alice", "2026-11-04"), kind: "credit" },
    e(30, "CAD", "coffee", "alice", "2026-11-01"),
    // A one-off in a fixed category is a one-off only.
    { ...e(400, "CAD", "rent", "alice", "2026-11-04"), oneOff: true as const },
    // Not in the parent: not counted at all.
    e(900, "CAD", "rent", "bob", "2026-11-01"),
  ];
  const rollup = rollupFor(entries, ["alice"], "sublog-home", new Set(["rent"]));

  it("keep what the sublog spent in its own fixed categories apart, refunds netted", () => {
    expect(rollup.sublogFixedByCategory).toEqual({ "sublog-home": { CAD: 1150 } });
    expect(rollup.fixedByDay).toEqual({ "01": { CAD: 1200 }, "04": { CAD: -50 } });
    expect(rollup.fixedByMember).toEqual({ alice: { CAD: 1150 } });
    expect(rollup.oneOffByCategory).toEqual({ "sublog-home": { CAD: 400 } });
    // The line itself still holds all of it.
    expect(rollup.byCategory).toEqual({ "sublog-home": { CAD: 1580 } });
  });

  it("file them under the fixed line on the parent's days, apart from the sublog's line", () => {
    const merged = mergeRollups(aggregateMonth([e(20, "CAD", "food", "alice", "2026-11-01")]), [
      { categoryId: "sublog-home", ...rollup },
    ]);
    expect(merged.sublogFixedByCategory).toEqual({ "sublog-home": { CAD: 1150 } });
    expect(merged.byDayCategory).toEqual({
      "01": { food: { CAD: 20 }, "sublog-home": { CAD: 30 }, [SUBLOG_FIXED_LINE]: { CAD: 1200 } },
      "04": {
        "sublog-home": { CAD: 0 },
        [ONE_OFF_LINE]: { CAD: 400 },
        [SUBLOG_FIXED_LINE]: { CAD: -50 },
      },
    });
    // The buddy's days leave them out like the parent's own fixed costs.
    const everyday = withoutFixedCosts(merged, new Set());
    expect(everyday.byDay["01"]).toEqual({ CAD: 50 });
    expect(everyday.totals).toEqual({ CAD: 50 });
  });

  it("are absent when the sublog has no fixed costs", () => {
    const plain = rollupFor(
      [e(30, "CAD", "coffee", "alice", "2026-11-01")],
      ["alice"],
      "l",
      new Set(["rent"]),
    );
    expect(plain.sublogFixedByCategory).toBeUndefined();
    expect(plain.fixedByDay).toBeUndefined();
    expect(
      mergeRollups(aggregateMonth([]), [{ categoryId: "l", ...plain }]).sublogFixedByCategory,
    ).toBeUndefined();
  });
});

describe("sublogFixedChanged", () => {
  const link = { linkId: "l1", categoryId: "sublog-l1", since: "2026-11", linkedBy: "u" };
  const cats = [
    { id: "food", name: "Food" },
    { id: "rent", name: "Rent", fixed: true },
  ];
  const sublog = (categories: unknown[]) => ({ categories, parentLink: link });

  it("is a sublog's fixed categories changing", () => {
    const before = sublog(cats);
    expect(sublogFixedChanged(before, sublog([cats[0], { ...cats[1], fixed: false }]))).toBe(true);
    expect(sublogFixedChanged(before, sublog([{ ...cats[0], fixed: true }, cats[1]]))).toBe(true);
    // A default fixed category (housing) added.
    expect(sublogFixedChanged(before, sublog([...cats, { id: "housing", name: "Home" }]))).toBe(
      true,
    );
  });

  it("isn't a rename, a budget, a plain new category, or archiving a fixed one", () => {
    const before = sublog(cats);
    expect(sublogFixedChanged(before, sublog([{ ...cats[0], name: "Eats" }, cats[1]]))).toBe(false);
    expect(
      sublogFixedChanged(before, sublog([{ ...cats[0], budget: { CAD: 400 } }, cats[1]])),
    ).toBe(false);
    expect(sublogFixedChanged(before, sublog([...cats, { id: "fun", name: "Fun" }]))).toBe(false);
    // Archived categories' spending is still fixed.
    expect(sublogFixedChanged(before, sublog([cats[0], { ...cats[1], archived: true }]))).toBe(
      false,
    );
  });

  it("is never true for a log that isn't a sublog", () => {
    expect(sublogFixedChanged({ categories: cats }, { categories: [] })).toBe(false);
    expect(sublogFixedChanged(undefined, undefined)).toBe(false);
  });
});

describe("stale roll-ups", () => {
  it("are live ones from before the fixed split; every new one has it, fixed costs or not", () => {
    expect(
      rollupFor([e(30, "CAD", "coffee", "alice", "2026-11-01")], ["alice"], "l"),
    ).toMatchObject({ fixedSplit: true });
    expect(isStaleRollup({})).toBe(true);
    expect(isStaleRollup({ fixedSplit: true })).toBe(false);
    // Frozen ones are never rebuilt: kept as they were, not stale.
    expect(isStaleRollup({ frozen: true })).toBe(false);
  });

  it("don't carry the marker into the parent's month", () => {
    const rollup = rollupFor([e(30, "CAD", "coffee", "alice", "2026-11-01")], ["alice"], "l");
    expect(mergeRollups(aggregateMonth([]), [{ categoryId: "l", ...rollup }])).not.toHaveProperty(
      "fixedSplit",
    );
  });
});
