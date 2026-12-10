import { describe, expect, it } from "vite-plus/test";
import { INCOME_CATEGORY, PAYMENTS_CATEGORY } from "./ledgerAggregate";
import {
  cleanParts,
  defaultParts,
  entryNet,
  entryShares,
  isStampOnly,
  monthSplitNet,
  needsStamp,
  resolveSplit,
  settleUpPlan,
  splitScopeChanged,
  sumSplitNets,
  type SplitLog,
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
    expect(defaultParts(solo, spend(10, "alice", { paidBy: "p-mum00001" }))).toEqual({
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
});

describe("needsStamp", () => {
  it("stamps in-scope expenses without a split while on", () => {
    expect(needsStamp(trip, spend(10, "alice"))).toBe(true);
    expect(
      needsStamp(trip, spend(10, "alice", { split: { parts: { alice: 1 }, mode: "mine" } })),
    ).toBe(false);
    expect(needsStamp(trip, pay(10, "sam", "alice"))).toBe(false);
    expect(needsStamp(trip, spend(10, "alice", { date: "2026-11-30" }))).toBe(false);
    expect(needsStamp({ ...trip, split: { ...trip.split, on: false } }, spend(10, "alice"))).toBe(
      false,
    );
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
