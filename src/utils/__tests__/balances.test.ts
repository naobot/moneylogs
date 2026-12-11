import { describe, expect, it } from "vite-plus/test";
import {
  balanceRows,
  balancesHeadline,
  directionOf,
  leaveWarningWords,
  openCurrencies,
  paymentSides,
  settleUpFor,
  signedCell,
  settleSuggestion,
  suggestWords,
} from "@/utils/balances";
import type { Participant } from "@/utils/split";

const MUM = "p-mum0000001";
// Alice is owed ¥ 6,200 and owes Kai $ 12.50 (the mockup's trip).
const net = {
  alice: { JPY: 6200, USD: -12.5 },
  sam: { JPY: -4100 },
  kai: { JPY: -2100, USD: 12.5 },
};
const participants: Participant[] = [
  { id: "alice", name: "Alice", kind: "member", you: true },
  { id: "sam", name: "Sam", kind: "member", you: false },
  { id: "kai", name: "Kai", kind: "member", you: false },
  { id: MUM, name: "Mum", kind: "person", you: false },
];

describe("balancesHeadline", () => {
  it("leads with what you're owed, then the rest", () => {
    expect(balancesHeadline(net, "alice")).toEqual({
      kind: "owed",
      amount: 6200,
      currency: "JPY",
      rest: ["and you owe 12.5 USD"],
    });
  });

  it("says what you owe when you're owed nothing", () => {
    expect(balancesHeadline(net, "sam")).toEqual({
      kind: "owe",
      amount: 4100,
      currency: "JPY",
      rest: [],
    });
  });

  it("is all square with nothing open, cents of rounding included", () => {
    expect(balancesHeadline({ alice: { JPY: 0.001 } }, "alice")).toEqual({ kind: "square" });
    expect(balancesHeadline(null, "alice")).toEqual({ kind: "square" });
  });
});

describe("balanceRows", () => {
  it("lists everyone, then someone who left with a balance, not one who's square", () => {
    const rows = balanceRows(
      { ...net, jo: { JPY: 300 }, gone: { JPY: 0 }, "p-old0000001": { USD: -1 } },
      participants,
      [
        { id: MUM, name: "Mum", addedBy: "alice" },
        { id: "p-old0000001", name: "Ren", addedBy: "alice", removed: true },
      ],
      (id) => (id === "jo" ? "Jo" : undefined),
    );
    expect(rows.map((r) => [r.name, r.standing])).toEqual([
      ["Alice", "member"],
      ["Sam", "member"],
      ["Kai", "member"],
      ["Mum", "person"],
      ["Jo", "former"],
      ["Ren", "former"],
    ]);
    expect(rows[3].amounts).toEqual({});
    expect(rows[4].amounts).toEqual({ JPY: 300 });
  });

  it("names someone who left and never logged anything, once that's known", () => {
    const owing = { alice: { JPY: 300 }, jo: { JPY: -300 } };
    const named = (found: string | null | undefined) =>
      balanceRows(owing, participants.slice(0, 1), [], () => found).find((r) => r.id === "jo")
        ?.name;
    // Still looking: no name yet (the table shows it loading).
    expect(named(undefined)).toBeUndefined();
    // Looked, and they never logged an entry here (PR #423 review: it stayed "…").
    expect(named(null)).toBe("someone who left");
    expect(named("Jo")).toBe("Jo");
  });
});

describe("cells and currencies", () => {
  it("signs a balance and leaves out the currency", () => {
    expect(signedCell(6200)).toBe("+ 6,200");
    expect(signedCell(-12.5)).toBe("− 12.5");
    expect(signedCell(undefined)).toBe("0");
    expect(signedCell(0.004)).toBe("0");
  });

  it("rounds yen and other coinless currencies to whole coins", () => {
    expect(signedCell(333.33, "JPY")).toBe("+ 333");
    expect(signedCell(-0.33, "JPY")).toBe("0");
    expect(signedCell(0.33, "USD")).toBe("+ 0.33");
    expect(openCurrencies({ a: { JPY: 0.34, USD: 0.34 } })).toEqual(["USD"]);
    expect(balancesHeadline({ alice: { KRW: -0.4 } }, "alice")).toEqual({ kind: "square" });
  });

  it("lists the currencies anyone isn't square in", () => {
    expect(openCurrencies({ a: { USD: 0, JPY: 1 }, b: { CAD: -2 } })).toEqual(["CAD", "JPY"]);
  });
});

describe("settling up", () => {
  const plan = settleUpFor(net, "alice");

  it("suggests what the plan has them paying you, or you paying them", () => {
    expect(settleSuggestion(plan, net, "alice", "sam", "JPY", "in")).toEqual({
      amount: 4100,
      source: "plan",
    });
    expect(settleSuggestion(plan, net, "alice", "kai", "USD", "out")).toEqual({
      amount: 12.5,
      source: "plan",
    });
    expect(settleSuggestion(plan, net, "alice", "sam", "USD", "in")).toEqual({
      amount: 0,
      source: "none",
    });
  });

  it("falls back to what settles part of both when the plan routes a debt elsewhere", () => {
    // Sam owes 5,000 and Kai 1,000; Alice is owed 1,000 and Jo 5,000. The plan has
    // Sam → Jo and Kai → Alice, but Sam paying Alice still moves both toward square.
    const routed = {
      alice: { JPY: 1000 },
      jo: { JPY: 5000 },
      sam: { JPY: -5000 },
      kai: { JPY: -1000 },
    };
    const plan2 = settleUpFor(routed, "alice");
    expect(plan2.some((t) => t.from === "sam" && t.to === "alice")).toBe(false);
    const sam = settleSuggestion(plan2, routed, "alice", "sam", "JPY", "in");
    expect(sam).toEqual({ amount: 1000, source: "net" });
    expect(suggestWords(sam, "Sam", "JPY", "in")).toBe(
      "Sam owes money here and you're owed some: up to 1,000 JPY settles part of both.",
    );
    expect(suggestWords(sam, "Sam", "JPY", "in")).not.toContain("lending");
    // From Sam's side: he owes, Alice is owed.
    expect(settleSuggestion(plan2, routed, "sam", "alice", "JPY", "out")).toEqual({
      amount: 1000,
      source: "net",
    });
    // Nobody owing the right way: nothing to suggest, and it reads as a loan.
    expect(settleSuggestion(plan2, routed, "alice", "jo", "JPY", "in")).toEqual({
      amount: 0,
      source: "none",
    });
  });

  it("puts your own payments first", () => {
    const others = settleUpFor({ ...net, x: { CAD: -5 }, y: { CAD: 5 } }, "alice");
    expect(others.at(-1)).toMatchObject({ from: "x", to: "y", currency: "CAD" });
  });

  it("words the suggestion and a payment with nothing owed", () => {
    expect(suggestWords({ amount: 4100, source: "plan" }, "Sam", "JPY", "in")).toBe(
      "Sam owes you 4,100 JPY. Less is fine: the rest stays owed.",
    );
    expect(suggestWords({ amount: 0, source: "none" }, "Sam", "USD", "out")).toBe(
      "You don't owe Sam anything in USD: this counts as lending it to them.",
    );
  });

  it("sets the sides by direction, and reads them back", () => {
    expect(paymentSides("in", "alice", "sam")).toEqual({ from: "sam", to: "alice" });
    expect(paymentSides("out", "alice", MUM)).toEqual({ from: "alice", to: MUM });
    expect(directionOf({ from: "alice", to: MUM }, "alice")).toEqual({
      direction: "out",
      other: MUM,
    });
    expect(directionOf({ from: "sam", to: "alice" }, "alice")).toEqual({
      direction: "in",
      other: "sam",
    });
  });
});

describe("leaveWarningWords", () => {
  it("says what you still owe or are owed", () => {
    expect(leaveWarningWords(net, "alice")).toMatch(
      /^You still are owed 6,200 JPY and owe 12.5 USD here\./,
    );
  });

  it("says nothing when you're square", () => {
    expect(leaveWarningWords(net, "nobody")).toBeNull();
    expect(leaveWarningWords(undefined, "alice")).toBeNull();
  });
});
