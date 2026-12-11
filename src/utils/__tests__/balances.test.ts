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
  suggestedAmount,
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

  it("lists the currencies anyone isn't square in", () => {
    expect(openCurrencies({ a: { USD: 0, JPY: 1 }, b: { CAD: -2 } })).toEqual(["CAD", "JPY"]);
  });
});

describe("settling up", () => {
  const plan = settleUpFor(net, "alice");

  it("suggests what the plan has them paying you, or you paying them", () => {
    expect(suggestedAmount(plan, "alice", "sam", "JPY", "in")).toBe(4100);
    expect(suggestedAmount(plan, "alice", "kai", "USD", "out")).toBe(12.5);
    expect(suggestedAmount(plan, "alice", "sam", "USD", "in")).toBe(0);
  });

  it("puts your own payments first", () => {
    const others = settleUpFor({ ...net, x: { CAD: -5 }, y: { CAD: 5 } }, "alice");
    expect(others.at(-1)).toMatchObject({ from: "x", to: "y", currency: "CAD" });
  });

  it("words the suggestion and a payment with nothing owed", () => {
    expect(suggestWords(4100, "Sam", "JPY", "in")).toBe(
      "Sam owes you 4,100 JPY. Less is fine: the rest stays owed.",
    );
    expect(suggestWords(0, "Sam", "USD", "out")).toBe(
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
