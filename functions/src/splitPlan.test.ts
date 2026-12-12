import { describe, expect, it } from "vite-plus/test";
import { INCOME_CATEGORY, PAYMENTS_CATEGORY } from "./ledgerAggregate";
import {
  claimBackfill,
  finishBackfill,
  BACKFILL_CLAIM_MS,
  mayNeedStamp,
  splitLogOf,
  cleanParts,
  currencyUnitCents,
  defaultParts,
  entryNet,
  entryShares,
  isStampOnly,
  monthSplitNet,
  needsStamp,
  resolveSplit,
  roundToUnit,
  EXACT_SETTLE_LIMIT,
  settleUpPlan,
  splitChangeKind,
  splitScopeChanged,
  sumSplitNets,
  type SplitLog,
  type SplitNet,
  earliestSplitSince,
} from "./splitPlan";

const trip: SplitLog = {
  split: { on: true, since: "2026-12-05" },
  memberUids: ["alice", "sam", "kai"],
};

const spend = (amount: number, authorUid: string, extra: object = {}) => ({
  amount,
  currency: "JPY",
  categoryId: "food",
  authorUid,
  date: "2026-12-10",
  ...extra,
});

const pay = (amount: number, from: string, to: string, authorUid = from, extra: object = {}) => ({
  amount,
  currency: "JPY",
  categoryId: PAYMENTS_CATEGORY,
  kind: "payment",
  from,
  to,
  authorUid,
  date: "2026-12-10",
  ...extra,
});

describe("entryShares", () => {
  it("shares equally and hands leftover cents to the largest remainders", () => {
    expect(entryShares(100, { a: 1, b: 1, c: 1 })).toEqual({ a: 33.34, b: 33.33, c: 33.33 });
    expect(entryShares(9000, { a: 2, b: 1, c: 1 })).toEqual({ a: 4500, b: 2250, c: 2250 });
  });

  it("always adds up to the amount", () => {
    const shares = entryShares(10.01, { x: 3, y: 7, z: 1 });
    const sum = Object.values(shares).reduce((s, n) => s + n, 0);
    expect(Math.round(sum * 100)).toBe(1001);
  });

  it("treats exact amounts that don't add up as proportions", () => {
    expect(entryShares(90, { a: 40, b: 20 })).toEqual({ a: 60, b: 30 });
  });

  it("returns nothing for no parts", () => {
    expect(entryShares(10, {})).toEqual({});
  });
});

describe("entryShares in whole coins (PR #423 review)", () => {
  it("never gives a fraction of a yen, and still adds up", () => {
    expect(entryShares(1000, { a: 1, b: 1, c: 1 }, "JPY")).toEqual({ a: 334, b: 333, c: 333 });
    expect(entryShares(1000, { a: 1, b: 1, c: 1 }, "USD")).toEqual({
      a: 333.34,
      b: 333.33,
      c: 333.33,
    });
    expect(entryShares(100, { a: 2, b: 1 }, "KRW")).toEqual({ a: 67, b: 33 });
  });

  it("gives a typed fraction's odd cents to one share", () => {
    const shares = entryShares(100.5, { a: 1, b: 1 }, "JPY");
    expect(shares).toEqual({ a: 50.5, b: 50 });
    expect(Object.values(shares).reduce((t, n) => t + n, 0)).toBe(100.5);
  });

  it("is unchanged for currencies with cents, or none given", () => {
    expect(entryShares(10.01, { x: 3, y: 7, z: 1 }, "EUR")).toEqual(
      entryShares(10.01, { x: 3, y: 7, z: 1 }),
    );
  });

  it("rounds to the currency's coin", () => {
    expect(currencyUnitCents("JPY")).toBe(100);
    expect(currencyUnitCents("USD")).toBe(1);
    expect(currencyUnitCents(undefined)).toBe(1);
    expect(roundToUnit(333.33, "JPY")).toBe(333);
    expect(roundToUnit(333.335, "CAD")).toBeCloseTo(333.34, 2);
  });

  it("nets an expense in whole yen, and the log calls sub-yen leftovers square", () => {
    const log = { split: { on: true, since: "2026-12-01" }, memberUids: ["a", "b", "c"] };
    const e = {
      amount: 1000,
      currency: "JPY",
      categoryId: "food",
      date: "2026-12-05",
      authorUid: "a",
      split: { parts: { a: 1, b: 1, c: 1 }, mode: "equal" },
    };
    expect(monthSplitNet(log, [e])).toEqual({
      a: { JPY: 666 },
      b: { JPY: -333 },
      c: { JPY: -333 },
    });
    // A month saved before whole-yen shares left thirds of a yen behind.
    expect(
      sumSplitNets([
        { a: { JPY: 666.67 }, b: { JPY: -333.33 }, c: { JPY: -333.34 } },
        { a: { JPY: -666.67 }, b: { JPY: 333 }, c: { JPY: 332 } },
      ]),
    ).toEqual({
      c: { JPY: -1.34 },
    });
  });

  it("plans settle-up payments in whole coins", () => {
    const plan = settleUpPlan({ a: { JPY: 333.33 }, b: { JPY: -166.67 }, c: { JPY: -166.66 } });
    for (const t of plan) expect(Number.isInteger(t.amount)).toBe(true);
  });
});

describe("cleanParts", () => {
  it("keeps positive finite numbers only", () => {
    expect(cleanParts({ a: 1, b: 0, c: -2, d: "3", e: NaN, f: 0.5 })).toEqual({ a: 1, f: 0.5 });
    expect(cleanParts(null)).toEqual({});
    expect(cleanParts([1, 2])).toEqual({});
  });
});

describe("defaultParts", () => {
  it("is equal among members by default", () => {
    expect(defaultParts(trip, spend(10, "alice"))).toEqual({ alice: 1, sam: 1, kai: 1 });
  });

  it("prefers the category's proportions, then the log's", () => {
    const log: SplitLog = {
      ...trip,
      split: {
        ...trip.split,
        weights: { alice: 2, sam: 1, kai: 1 },
        byCategory: { lodging: { alice: 1, sam: 1 } },
      },
    };
    expect(defaultParts(log, spend(10, "alice"))).toEqual({ alice: 2, sam: 1, kai: 1 });
    expect(defaultParts(log, spend(10, "alice", { categoryId: "lodging" }))).toEqual({
      alice: 1,
      sam: 1,
    });
  });

  it("ignores proportions that hold no positive weight", () => {
    const log: SplitLog = { ...trip, split: { ...trip.split, weights: { alice: 0 } } };
    expect(defaultParts(log, spend(10, "alice"))).toEqual({ alice: 1, sam: 1, kai: 1 });
  });

  it("is just the payer in a solo log", () => {
    const solo: SplitLog = { split: { on: true, since: "2026-12-01" }, memberUids: ["alice"] };
    expect(defaultParts(solo, spend(10, "alice"))).toEqual({ alice: 1 });
    // Paid by someone without an account: half theirs, half yours.
    expect(defaultParts(solo, spend(10, "alice", { paidBy: "p-mum00001" }))).toEqual({
      alice: 1,
      "p-mum00001": 1,
    });
  });

  it("resolveSplit marks the default", () => {
    expect(resolveSplit(trip, spend(10, "alice")).mode).toBe("default");
  });
});

describe("entryNet", () => {
  it("owes the payer everyone else's share", () => {
    expect(entryNet(trip, spend(9000, "alice"))).toEqual({ alice: 6000, sam: -3000, kai: -3000 });
  });

  it("uses the stored split over the defaults", () => {
    const e = spend(9000, "alice", { split: { parts: { alice: 1, sam: 2 }, mode: "shares" } });
    expect(entryNet(trip, e)).toEqual({ alice: 6000, sam: -6000 });
  });

  it("nets to nothing for just mine", () => {
    const e = spend(5800, "alice", { split: { parts: { alice: 1 }, mode: "mine" } });
    expect(entryNet(trip, e)).toEqual({});
  });

  it("reverses for a refund", () => {
    const e = spend(300, "alice", { kind: "credit" });
    expect(entryNet(trip, e)).toEqual({ alice: -200, sam: 100, kai: 100 });
  });

  it("never splits income", () => {
    const e = spend(300, "alice", { kind: "credit", categoryId: INCOME_CATEGORY });
    expect(entryNet(trip, e)).toEqual({});
  });

  it("leaves expenses before `since` alone", () => {
    expect(entryNet(trip, spend(900, "alice", { date: "2026-12-04" }))).toEqual({});
  });

  it("owes a placeholder who paid", () => {
    const solo: SplitLog = { split: { on: true, since: "2026-12-01" }, memberUids: ["alice"] };
    const e = spend(9000, "alice", {
      paidBy: "p-mum00001",
      split: { parts: { alice: 1, "p-mum00001": 1 }, mode: "equal" },
    });
    expect(entryNet(solo, e)).toEqual({ "p-mum00001": 4500, alice: -4500 });
  });

  it("counts payments both ways, in or out of scope", () => {
    expect(entryNet(trip, pay(3000, "sam", "alice"))).toEqual({ sam: 3000, alice: -3000 });
    expect(entryNet(trip, pay(3000, "sam", "alice", "sam", { date: "2026-01-01" }))).toEqual({
      sam: 3000,
      alice: -3000,
    });
  });

  it("only counts stamped splits once splitting is off", () => {
    const off: SplitLog = { ...trip, split: { ...trip.split, on: false } };
    expect(entryNet(off, spend(900, "alice"))).toEqual({});
    const stamped = spend(900, "alice", {
      split: { parts: { alice: 1, sam: 1 }, mode: "default" },
    });
    expect(entryNet(off, stamped)).toEqual({ alice: 450, sam: -450 });
  });

  it("does nothing without settings", () => {
    expect(entryNet({ memberUids: ["a", "b"] }, spend(10, "a"))).toEqual({});
  });
});

describe("monthSplitNet + sumSplitNets", () => {
  it("adds a month up per currency and drops anyone square", () => {
    const net = monthSplitNet(trip, [
      spend(9000, "alice"),
      spend(3000, "sam"),
      pay(2000, "kai", "alice"),
      {
        ...spend(30, "kai"),
        currency: "USD",
        split: { parts: { kai: 1, alice: 1 }, mode: "equal" },
      },
    ]);
    expect(net).toEqual({
      alice: { JPY: 3000, USD: -15 },
      sam: { JPY: -1000 },
      kai: { JPY: -2000, USD: 15 },
    });
  });

  it("sums months and tidies zeros", () => {
    expect(
      sumSplitNets([
        { a: { JPY: 100 }, b: { JPY: -100 } },
        { a: { JPY: -100 }, b: { JPY: 100 } },
      ]),
    ).toEqual({});
    expect(sumSplitNets([{ a: { JPY: 1 } }, undefined, { a: { JPY: 2, CAD: 1 } }])).toEqual({
      a: { JPY: 3, CAD: 1 },
    });
  });
});

describe("settleUpPlan", () => {
  it("settles with the fewest payments, per currency", () => {
    expect(
      settleUpPlan({
        alice: { JPY: 6200, USD: -12.5 },
        sam: { JPY: -4100 },
        kai: { JPY: -2100, USD: 12.5 },
      }),
    ).toEqual([
      { currency: "JPY", from: "sam", to: "alice", amount: 4100 },
      { currency: "JPY", from: "kai", to: "alice", amount: 2100 },
      { currency: "USD", from: "alice", to: "kai", amount: 12.5 },
    ]);
  });

  it("is empty when everyone's square", () => {
    expect(settleUpPlan({})).toEqual([]);
  });

  // PR #418 review: largest-first alone takes 4 here; the fewest is 3.
  it("finds groups that settle among themselves", () => {
    const plan = settleUpPlan({
      a: { CAD: -6 },
      b: { CAD: -5 },
      c: { CAD: -2 },
      d: { CAD: 7 },
      e: { CAD: 6 },
    });
    expect(plan).toHaveLength(3);
    expect(plan).toContainEqual({ currency: "CAD", from: "a", to: "e", amount: 6 });
    expect(plan).toContainEqual({ currency: "CAD", from: "b", to: "d", amount: 5 });
    expect(plan).toContainEqual({ currency: "CAD", from: "c", to: "d", amount: 2 });
  });

  const balancesAfter = (net: SplitNet, plan: ReturnType<typeof settleUpPlan>) => {
    const cents: Record<string, number> = {};
    for (const [id, amounts] of Object.entries(net)) cents[id] = Math.round((amounts.X ?? 0) * 100);
    for (const t of plan) {
      cents[t.from] += Math.round(t.amount * 100);
      cents[t.to] -= Math.round(t.amount * 100);
    }
    return cents;
  };

  // Brute force: the fewest payments is n minus the most zero-sum groups.
  const fewest = (values: number[]): number => {
    const n = values.length;
    let best = 0;
    const search = (left: number[], groups: number) => {
      if (!left.length) return void (best = Math.max(best, groups));
      const [first, ...others] = left;
      for (let mask = 0; mask < 1 << others.length; mask++) {
        const inGroup = [first, ...others.filter((_, i) => mask & (1 << i))];
        if (inGroup.reduce((t, i) => t + values[i], 0) !== 0) continue;
        search(
          others.filter((_, i) => !(mask & (1 << i))),
          groups + 1,
        );
      }
    };
    search(
      values.map((_, i) => i),
      0,
    );
    return n - best;
  };

  it("always settles everyone, in the fewest payments, for small groups", () => {
    let seed = 7;
    const random = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    for (let round = 0; round < 200; round++) {
      const n = 2 + Math.floor(random() * 7);
      const values = Array.from({ length: n - 1 }, () => Math.floor(random() * 9 - 4) * 100);
      values.push(-values.reduce((t, v) => t + v, 0));
      const nonZero = values.filter((v) => v !== 0);
      const net = Object.fromEntries(values.map((v, i) => [`p${i}`, { X: v / 100 }]));
      const plan = settleUpPlan(net);
      expect(Object.values(balancesAfter(net, plan)).every((c) => c === 0)).toBe(true);
      expect(plan).toHaveLength(nonZero.length ? fewest(nonZero) : 0);
    }
  });

  it("handles balances too big for 32 bits of cents", () => {
    expect(
      settleUpPlan({ a: { KRW: -30_000_000 }, b: { KRW: -20_000_000 }, c: { KRW: 50_000_000 } }),
    ).toEqual([
      { currency: "KRW", from: "a", to: "c", amount: 30_000_000 },
      { currency: "KRW", from: "b", to: "c", amount: 20_000_000 },
    ]);
  });

  it("still settles everyone past the exact limit", () => {
    const net: SplitNet = {};
    for (let i = 0; i < EXACT_SETTLE_LIMIT + 5; i++) net[`p${i}`] = { X: i % 2 ? i : -(i + 1) };
    net.last = { X: -Object.values(net).reduce((t, a) => t + a.X, 0) };
    const plan = settleUpPlan(net);
    expect(Object.values(balancesAfter(net, plan)).every((c) => c === 0)).toBe(true);
    expect(plan.length).toBeLessThan(Object.keys(net).length);
  });
});

describe("needsStamp", () => {
  it("stamps in-scope expenses without a split while on", () => {
    expect(needsStamp(trip, spend(10, "alice"))).toBe(true);
    expect(
      needsStamp(trip, spend(10, "alice", { split: { parts: { alice: 1 }, mode: "mine" } })),
    ).toBe(false);
    expect(needsStamp(trip, pay(10, "sam", "alice"))).toBe(false);
    expect(needsStamp(trip, spend(10, "alice", { date: "2026-11-30" }))).toBe(false);
    expect(needsStamp({ memberUids: trip.memberUids }, spend(10, "alice"))).toBe(false);
  });
});

// PR #419 review: an expense logged while splitting was paused was stamped with the
// default when it was turned back on, charging everyone for it.
describe("splitting paused", () => {
  const paused = { ...trip, split: { ...trip.split, on: false } };

  it("stamps what's logged meanwhile as the payer's alone", () => {
    expect(needsStamp(paused, spend(60, "alice"))).toBe(true);
    expect(resolveSplit(paused, spend(60, "alice"))).toEqual({
      parts: { alice: 1 },
      mode: "paused",
    });
  });

  it("charges nobody, then or once splitting is back on", () => {
    const stamped = spend(60, "alice", { split: resolveSplit(paused, spend(60, "alice")) });
    expect(entryNet(paused, stamped)).toEqual({});
    expect(entryNet(trip, stamped)).toEqual({});
    expect(needsStamp(trip, stamped)).toBe(false);
  });

  it("is the server's own stamp, which needs no recompute", () => {
    const before = spend(60, "alice");
    expect(isStampOnly(before, { ...before, split: resolveSplit(paused, before) })).toBe(true);
  });
});

describe("splitScopeChanged", () => {
  it("changes with on and since, never with proportions", () => {
    expect(splitScopeChanged(undefined, { on: true, since: "2026-12-01" })).toBe(true);
    expect(splitScopeChanged({ on: true, since: "a" }, { on: false, since: "a" })).toBe(true);
    expect(splitScopeChanged({ on: true, since: "a" }, { on: true, since: "b" })).toBe(true);
    expect(
      splitScopeChanged({ on: true, since: "a" }, { on: true, since: "a", weights: { x: 2 } }),
    ).toBe(false);
  });
});

describe("isStampOnly", () => {
  const before = spend(10, "alice", { note: "ramen" });
  it("spots the server's default stamp", () => {
    expect(
      isStampOnly(before, { ...before, split: { parts: { alice: 1 }, mode: "default" } }),
    ).toBe(true);
  });
  it("treats any other change as real", () => {
    expect(isStampOnly(before, { ...before, split: { parts: { alice: 1 }, mode: "mine" } })).toBe(
      false,
    );
    expect(
      isStampOnly(before, {
        ...before,
        amount: 20,
        split: { parts: { alice: 1 }, mode: "default" },
      }),
    ).toBe(false);
    expect(isStampOnly(undefined, before)).toBe(false);
  });
});

// PR #418 review: proportions naming someone who left, was removed, or was never in the log.
describe("default split with people who can't share", () => {
  const log = {
    split: { on: true, since: "2026-12-01", weights: { a: 2, b: 1, gone: 1, "p-old000001": 1 } },
    memberUids: ["a", "b"],
    peopleIds: [],
  };
  const entry = {
    authorUid: "a",
    amount: 60,
    currency: "CAD",
    date: "2026-12-05",
    categoryId: "food",
  };

  it("charges only current members and people", () => {
    expect(defaultParts(log, entry)).toEqual({ a: 2, b: 1 });
  });

  it("ignores strangers in a category's proportions too", () => {
    expect(
      defaultParts(
        { ...log, split: { ...log.split, byCategory: { food: { stranger: 5, a: 1 } } } },
        entry,
      ),
    ).toEqual({ a: 1 });
  });

  it("falls back to equal when nobody named can still share", () => {
    expect(defaultParts({ ...log, split: { ...log.split, weights: { gone: 1 } } }, entry)).toEqual({
      a: 1,
      b: 1,
    });
  });

  it("reads who can still share from the ledger doc", () => {
    expect(
      splitLogOf({
        memberUids: ["a"],
        people: [
          { id: "p-mum0000001", name: "Mum" },
          { id: "p-old0000001", name: "Old", removed: true },
        ],
      }).peopleIds,
    ).toEqual(["p-mum0000001"]);
  });
});

// PR #418 review: half cents rounded separately for + and − left unsettleable balances.
describe("half cents", () => {
  const log = { split: { on: true, since: "2026-12-01" }, memberUids: ["a", "b"], peopleIds: [] };
  const sum = (net: Record<string, number>) =>
    Math.round(Object.values(net).reduce((t, n) => t + n, 0) * 100);

  it("moves a payment by the same cents on both sides", () => {
    const net = entryNet(log, {
      kind: "payment",
      categoryId: PAYMENTS_CATEGORY,
      from: "a",
      to: "b",
      authorUid: "a",
      amount: 10.125,
      currency: "KWD",
      date: "2026-12-05",
    });
    expect(sum(net)).toBe(0);
    expect(net.a).toBe(-net.b);
  });

  it("keeps a refund's shares adding up to zero", () => {
    for (const amount of [10.125, 0.005, 3.335, 7.015]) {
      const net = entryNet(log, {
        kind: "credit",
        authorUid: "a",
        amount,
        currency: "KWD",
        date: "2026-12-05",
        categoryId: "food",
      });
      expect(sum(net)).toBe(0);
    }
  });
});

describe("mayNeedStamp", () => {
  const e = { authorUid: "a", amount: 5, currency: "CAD", date: "2026-12-05", categoryId: "food" };
  it("is true only for expenses and refunds without a usable split", () => {
    expect(mayNeedStamp(e)).toBe(true);
    expect(mayNeedStamp({ ...e, kind: "credit" })).toBe(true);
    expect(mayNeedStamp({ ...e, split: { parts: { a: 1 }, mode: "mine" } })).toBe(false);
    expect(mayNeedStamp({ ...e, kind: "credit", categoryId: INCOME_CATEGORY })).toBe(false);
    expect(
      mayNeedStamp({ ...e, kind: "payment", categoryId: PAYMENTS_CATEGORY, from: "a", to: "b" }),
    ).toBe(false);
  });
});

describe("split backfill, one at a time per log", () => {
  const now = 1_000_000;

  it("runs when nothing is running", () => {
    expect(claimBackfill(undefined, "2026-11-01", now)).toEqual({
      run: true,
      from: "2026-11-01",
      lock: { until: now + BACKFILL_CLAIM_MS, pending: false, from: null },
    });
  });

  it("leaves a burst for the running one, reaching back to the earliest", () => {
    let lock: unknown = claimBackfill(undefined, "2026-11-01", now).lock;
    for (const from of ["2026-10-01", "2026-12-01", "2026-09-15"]) {
      const claim = claimBackfill(lock, from, now + 1000);
      expect(claim.run).toBe(false);
      lock = claim.lock;
    }
    const done = finishBackfill(lock, now + 2000);
    expect(done).toMatchObject({ again: true, from: "2026-09-15" });
    expect(finishBackfill(done.lock, now + 3000)).toEqual({
      again: false,
      lock: { until: 0, pending: false, from: null },
    });
  });

  it("treats every month (null) as the earliest", () => {
    const running = claimBackfill(undefined, "2026-11-01", now).lock;
    const first = claimBackfill(running, null, now + 1).lock;
    expect(claimBackfill(first, "2026-01-01", now + 2).lock.from).toBeNull();
  });

  it("takes over a lapsed claim and what it left pending", () => {
    const stuck = { until: now - 1, pending: true, from: "2026-08-01" };
    expect(claimBackfill(stuck, "2026-11-01", now)).toMatchObject({
      run: true,
      from: "2026-08-01",
    });
  });
});

describe("splitChangeKind", () => {
  const on = { on: true, since: "2026-12-01" };
  it("says what the others would notice", () => {
    expect(splitChangeKind(undefined, on)).toBe("on");
    expect(splitChangeKind(on, { ...on, on: false })).toBe("off");
    expect(splitChangeKind(on, { ...on, since: "2026-11-01" })).toBe("since");
    expect(splitChangeKind(on, { ...on, weights: { a: 2, b: 1 } })).toBe("proportions");
    expect(splitChangeKind(on, { ...on, byCategory: { food: { a: 1 } } })).toBe("proportions");
  });

  it("ignores restamps and changes while off", () => {
    expect(splitChangeKind(on, { ...on })).toBeNull();
    expect(
      splitChangeKind({ ...on, weights: { a: 1, b: 2 } }, { ...on, weights: { b: 2, a: 1 } }),
    ).toBeNull();
    expect(
      splitChangeKind({ on: false, since: "2026-12-01" }, { on: false, since: "2026-11-01" }),
    ).toBeNull();
  });
});

describe("solo log, paid by someone without an account", () => {
  const solo = {
    split: { on: true, since: "2026-12-01" },
    memberUids: ["me"],
    peopleIds: ["p-mum0000001"],
  };
  const lunch = {
    authorUid: "me",
    amount: 9000,
    currency: "JPY",
    date: "2026-12-10",
    categoryId: "food",
  };

  it("is half theirs, half yours by default", () => {
    expect(defaultParts(solo, { ...lunch, paidBy: "p-mum0000001" })).toEqual({
      me: 1,
      "p-mum0000001": 1,
    });
    expect(entryNet(solo, { ...lunch, paidBy: "p-mum0000001" })).toEqual({
      me: -4500,
      "p-mum0000001": 4500,
    });
  });

  it("is yours alone when you paid", () => {
    expect(defaultParts(solo, lunch)).toEqual({ me: 1 });
  });
});

describe("earliestSplitSince", () => {
  it("is the 1st of last month", () => {
    expect(earliestSplitSince("2026-12-10")).toBe("2026-11-01");
    expect(earliestSplitSince("2026-12-01")).toBe("2026-11-01");
    expect(earliestSplitSince("2027-01-31")).toBe("2026-12-01");
  });
});

describe("weights past the app's limits (PR #420 review)", () => {
  it("are dropped, so shares never overflow", () => {
    expect(cleanParts({ a: 1e300, b: 1 })).toEqual({ b: 1 });
    expect(entryShares(100, { a: 1e300, b: 1e300, c: 1 })).toEqual({ c: 100 });
    expect(entryShares(100, { a: 1e9, b: 1e9 })).toEqual({ a: 50, b: 50 });
  });
});
