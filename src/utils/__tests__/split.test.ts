import { describe, expect, it } from "vite-plus/test";
import type { Ledger, LedgerPerson } from "@/types/ledger";
import {
  activePeople,
  peopleToShow,
  withPersonRestored,
  entrySplitMark,
  splitMarkWords,
  defaultChoiceLabel,
  paidByChoice,
  paidByEffect,
  paymentWords,
  sheetError,
  sheetFrom,
  sheetShares,
  sheetSplit,
  splitChipLabel,
  peopleOf,
  withoutCategorySplits,
  namesIn,
  sharingIds,
  balanceWords,
  isEqualParts,
  newPersonId,
  nextSplit,
  openBalance,
  partsLabel,
  peopleFields,
  personNameError,
  splitParticipants,
  weightsForEditor,
  withPersonAdded,
  withPersonRemoved,
  withPersonRenamed,
} from "../split";

const ref = (id: string) => ({ id }) as unknown as NonNullable<Ledger["members"]>[number];
const mum: LedgerPerson = { id: "p-mum0000001", name: "Mum", addedBy: "u1" };
const gone: LedgerPerson = { id: "p-gone000001", name: "Dana", addedBy: "u1", removed: true };

describe("splitParticipants", () => {
  it("lists you first, then other members, then people still in use", () => {
    const names: Record<string, string> = { d1: "Alice", d2: "Sam" };
    const list = splitParticipants(
      { memberUids: ["u1", "u2"], members: [ref("d1"), ref("d2")], people: [mum, gone] },
      (doc) => names[doc],
      "u2",
    );
    expect(list).toEqual([
      { id: "u2", name: "Sam", kind: "member", you: true },
      { id: "u1", name: "Alice", kind: "member", you: false },
      { id: mum.id, name: "Mum", kind: "person", you: false },
    ]);
  });
});

describe("people", () => {
  it("makes ids the rules accept", () => {
    expect(newPersonId()).toMatch(/^p-[a-z0-9]{10}$/);
  });

  it("checks names: empty, too long, or taken (any case) by someone still in use", () => {
    expect(personNameError("  ", [mum])).toBe("empty");
    expect(personNameError("x".repeat(41), [mum])).toBe("too-long");
    expect(personNameError("mum", [mum])).toBe("taken");
    expect(personNameError("Mum", [mum], mum.id)).toBeNull();
    expect(personNameError("Dana", [gone])).toBeNull();
  });

  it("adds a trimmed name, up to the limit (removed people count)", () => {
    expect(withPersonAdded([mum], " Grandpa ", "u1", "p-grandpa001")).toEqual([
      mum,
      { id: "p-grandpa001", name: "Grandpa", addedBy: "u1" },
    ]);
    const twenty = Array.from({ length: 20 }, (_, i) => ({ ...gone, id: `p-gone${i}aaaa` }));
    expect(withPersonAdded(twenty, "Grandpa", "u1")).toBe("full");
  });

  it("renames, and removes by marking", () => {
    expect(withPersonRenamed([mum], mum.id, "Mom")).toEqual([{ ...mum, name: "Mom" }]);
    expect(withPersonRemoved([mum], mum.id)).toEqual([{ ...mum, removed: true }]);
    expect(activePeople({ people: [mum, gone] })).toEqual([mum]);
  });

  it("writes the list and its ids side by side", () => {
    expect(peopleFields([mum, gone])).toEqual({
      people: [mum, gone],
      peopleIds: [mum.id, gone.id],
    });
  });
});

describe("nextSplit", () => {
  it("merges a change and drops weights for anyone who can't share", () => {
    expect(
      nextSplit(
        { on: true, since: "2026-12-01", weights: { u1: 2, u2: 1 } },
        { weights: { u1: 2, gone: 1 } },
        ["u1", "u2"],
      ),
    ).toEqual({ on: true, since: "2026-12-01", weights: { u1: 2 } });
  });

  it("leaves out empty proportions", () => {
    expect(
      nextSplit(
        { on: true, since: "2026-12-01" },
        { weights: undefined, byCategory: { food: {} } },
        ["u1"],
      ),
    ).toEqual({ on: true, since: "2026-12-01" });
  });

  it("keeps category proportions", () => {
    expect(
      nextSplit({ on: false, since: "2026-12-01" }, { byCategory: { lodging: { u1: 1, u2: 3 } } }, [
        "u1",
        "u2",
      ]).byCategory,
    ).toEqual({ lodging: { u1: 1, u2: 3 } });
  });
});

describe("proportions", () => {
  const people = [
    { id: "u1", kind: "member" as const },
    { id: "u2", kind: "member" as const },
    { id: mum.id, kind: "person" as const },
  ];

  it("labels them", () => {
    expect(partsLabel(undefined, people)).toBe("equal");
    expect(partsLabel(undefined, [people[0]])).toBe("just you");
    expect(partsLabel({ u1: 1, u2: 1, [mum.id]: 1 }, people)).toBe("equal · 3");
    expect(partsLabel({ u1: 2, u2: 1, [mum.id]: 1 }, people)).toBe("2 : 1 : 1");
    expect(isEqualParts({ a: 2, b: 2 })).toBe(true);
  });

  it("shows the default in the editor: members 1, people 0", () => {
    expect(weightsForEditor(undefined, people)).toEqual({ u1: 1, u2: 1, [mum.id]: 0 });
    expect(weightsForEditor({ u1: 3 }, people)).toEqual({ u1: 3, u2: 0, [mum.id]: 0 });
  });
});

describe("balances", () => {
  it("keeps what isn't settled, to the cent", () => {
    expect(openBalance({ [mum.id]: { JPY: -4500, CAD: 0.001 } }, mum.id)).toEqual({ JPY: -4500 });
    expect(openBalance(undefined, mum.id)).toEqual({});
  });

  it("says it in words", () => {
    expect(balanceWords({})).toBe("square");
    expect(balanceWords({ JPY: -4500 })).toMatch(/^owes .*4,500/);
    expect(balanceWords({ USD: 12.5 })).toMatch(/^is owed .*12\.5/);
  });
});

// PR #419 review: removed people mustn't keep proportions.
describe("who can still share", () => {
  it("is members and people who haven't been removed", () => {
    expect(sharingIds({ memberUids: ["u1"], people: [mum, gone] })).toEqual(["u1", mum.id]);
  });

  it("drops a removed person's weights when the settings are next written", () => {
    const split = { on: true, since: "2026-12-01", weights: { u1: 1, [gone.id]: 2 } };
    expect(namesIn(split, gone.id)).toBe(true);
    expect(nextSplit(split, {}, sharingIds({ memberUids: ["u1"], people: [mum, gone] }))).toEqual({
      on: true,
      since: "2026-12-01",
      weights: { u1: 1 },
    });
    expect(namesIn({ byCategory: { food: { [mum.id]: 1 } } }, mum.id)).toBe(true);
    expect(namesIn({ weights: { u1: 1 } }, mum.id)).toBe(false);
  });
});

describe("the split sheet", () => {
  const ps = [
    { id: "u1", name: "Alice", kind: "member" as const, you: true },
    { id: "u2", name: "Sam", kind: "member" as const, you: false },
    { id: "u3", name: "Kai", kind: "member" as const, you: false },
  ];

  it("opens on the default, or on the entry's own split", () => {
    expect(sheetFrom(undefined, { u1: 1, u2: 1, u3: 1 }, ps)).toMatchObject({
      mode: "equal",
      mine: false,
      included: { u1: true, u2: true, u3: true },
    });
    expect(sheetFrom({ parts: { u1: 4000, u2: 5000 }, mode: "exact" }, {}, ps)).toMatchObject({
      mode: "amounts",
      included: { u1: true, u2: true, u3: false },
      values: { u1: "4000", u2: "5000", u3: "" },
    });
    expect(sheetFrom(undefined, { u1: 2, u2: 1, u3: 1 }, ps).mode).toBe("shares");
  });

  it("makes equal, shares, exact and just-mine splits", () => {
    const base = sheetFrom(undefined, { u1: 1, u2: 1, u3: 1 }, ps);
    expect(sheetSplit({ ...base, included: { ...base.included, u3: false } }, "u1")).toEqual({
      parts: { u1: 1, u2: 1 },
      mode: "equal",
    });
    expect(
      sheetSplit({ ...base, mode: "shares", values: { u1: "2", u2: "1", u3: "1" } }, "u1"),
    ).toEqual({ parts: { u1: 2, u2: 1, u3: 1 }, mode: "shares" });
    expect(sheetSplit({ ...base, mine: true }, "u1")).toEqual({ parts: { u1: 1 }, mode: "mine" });
  });

  it("checks amounts add up, and that someone pays", () => {
    const amounts = { ...sheetFrom(undefined, { u1: 1, u2: 1 }, ps), mode: "amounts" as const };
    expect(sheetError({ ...amounts, values: { u1: "4000", u2: "5000" } }, 9000)).toBeNull();
    expect(sheetError({ ...amounts, values: { u1: "4000", u2: "4000" } }, 9000)).toBe("sum");
    expect(sheetError({ ...amounts, values: { u1: "x", u2: "5000" } }, 9000)).toBe("bad-number");
    expect(sheetError({ ...amounts, included: {} }, 9000)).toBe("nobody");
    expect(sheetShares({ ...amounts, values: { u1: "4000", u2: "5000" } }, 9000, "u1")).toEqual({
      u1: 4000,
      u2: 5000,
    });
  });

  it("labels the chip", () => {
    expect(splitChipLabel(undefined, { u1: 1, u2: 1, u3: 1 }, 9000, "JPY", ps)).toMatch(
      /^÷ split 3 ways · 3,000 JPY each$/,
    );
    expect(
      splitChipLabel(undefined, { u1: 1, [mum.id]: 1 }, 9000, "JPY", [
        ps[0],
        { id: mum.id, name: "Mum", kind: "person", you: false },
      ]),
    ).toMatch(/^÷ you and Mum · 4,500 JPY each$/);
    expect(
      splitChipLabel({ parts: { u1: 2, u2: 1 }, mode: "shares" }, { u1: 2, u2: 1 }, 9, "JPY", ps),
    ).toBe("÷ custom");
    expect(splitChipLabel({ parts: { u1: 1 }, mode: "mine" }, { u1: 1 }, 9, "JPY", ps)).toBe(
      "just mine",
    );
    expect(splitChipLabel(undefined, { u1: 1 }, 9, "JPY", ps)).toBe("just mine");
  });
});

describe("entry rows", () => {
  it("marks splits picked by hand, and just mine", () => {
    expect(entrySplitMark({ split: { parts: { a: 1 }, mode: "default" } })).toBeNull();
    expect(entrySplitMark({ split: { parts: { a: 1 }, mode: "paused" } })).toBeNull();
    expect(entrySplitMark({ split: { parts: { a: 2, b: 1 }, mode: "shares" } })).toBe("custom");
    expect(entrySplitMark({ split: { parts: { a: 1 }, mode: "mine" } })).toBe("mine");
  });

  it("says whose an entry kept to one person is, from where you stand", () => {
    const bobs = { authorUid: "bob", split: { parts: { bob: 1 }, mode: "mine" as const } };
    expect(splitMarkWords(bobs, "bob", "Bob")).toBe("just mine");
    expect(splitMarkWords(bobs, "alice", "Bob")).toBe("just Bob's");
    // Their name still loading: nothing wrong shown meanwhile.
    expect(splitMarkWords(bobs, "alice", undefined)).toBe("just theirs");
    expect(splitMarkWords(bobs, "alice", "deleted user")).toBe("just deleted user's");
    expect(
      splitMarkWords(
        { authorUid: "bob", split: { parts: { bob: 2, alice: 1 }, mode: "shares" } },
        "alice",
        "Bob",
      ),
    ).toBe("÷ custom");
    expect(splitMarkWords({ authorUid: "bob" }, "alice", "Bob")).toBeNull();
  });

  it("says a payment from where you stand", () => {
    const name = (id: string) => ({ u2: "Kai", [mum.id]: "Mum" })[id] ?? "someone";
    expect(paymentWords({ from: "u1", to: mum.id }, "u1", name)).toBe("you paid Mum");
    expect(paymentWords({ from: "u2", to: "u1" }, "u1", name)).toBe("Kai paid you");
    expect(paymentWords({ from: "u2", to: mum.id }, "u1", name)).toBe("Kai paid Mum");
  });

  it("explains paid by", () => {
    expect(paidByEffect("Mum", 4500, 9000, "JPY")).toBe(
      "You owe Mum 4,500 JPY. Your 4,500 JPY counts as your spending.",
    );
    expect(paidByEffect("Mum", 4500, 9000, "JPY", "food")).toBe(
      "You owe Mum 4,500 JPY. Your 4,500 JPY counts as your food spending.",
    );
    expect(paidByEffect("Mum", 9000, 9000, "JPY", "food")).toBe(
      "You owe Mum 9,000 JPY. All of it counts as your food spending.",
    );
    expect(paidByEffect("Mum", 0, 9000, "JPY")).toMatch(/not your spending/);
    expect(paidByEffect("Mum", 0, 0, "JPY")).toMatch(/^Mum paid\. You'll owe them your share/);
  });

  it("says what the paid-by line's split is", () => {
    expect(paidByChoice(null)).toBe("default");
    expect(paidByChoice({ parts: { a: 1 }, mode: "default" })).toBe("default");
    expect(paidByChoice({ parts: { a: 1 }, mode: "mine" })).toBe("mine");
    expect(paidByChoice({ parts: { a: 2, b: 1 }, mode: "shares" })).toBe("custom");
    const ps = [
      { id: "me", you: true },
      { id: "p-mum0000001", you: false },
      { id: "sam", you: false },
    ];
    expect(defaultChoiceLabel({ me: 1, "p-mum0000001": 1 }, ps)).toBe("half each");
    expect(defaultChoiceLabel({ me: 1, "p-mum0000001": 1, sam: 1 }, ps)).toBe("equal · 3 ways");
    expect(defaultChoiceLabel({ me: 2, sam: 1 }, ps)).toBe("the usual split");
    expect(defaultChoiceLabel({ me: 1 }, ps)).toBe("all mine");
    expect(defaultChoiceLabel({ sam: 1 }, ps)).toBe("none of it mine");
  });

  it("marks an entry someone else paid that's all the logger's as all theirs", () => {
    const entry = {
      authorUid: "alice",
      paidBy: "p-mum0000001",
      split: { parts: { alice: 1 }, mode: "mine" as const },
    };
    expect(splitMarkWords(entry, "alice", "Alice")).toBe("all mine");
    expect(splitMarkWords(entry, "bob", "Alice")).toBe("all Alice's");
  });
});

describe("withoutCategorySplits", () => {
  const split = {
    on: true,
    since: "2026-12-01",
    byCategory: { food: { a: 1 }, lodging: { b: 1 } },
  };
  it("drops the split of a deleted category (PR #420 review)", () => {
    expect(withoutCategorySplits(split, ["food"])).toEqual({
      on: true,
      since: "2026-12-01",
      byCategory: { food: { a: 1 } },
    });
    expect(withoutCategorySplits(split, [])).toEqual({ on: true, since: "2026-12-01" });
  });
  it("leaves settings alone when nothing goes", () => {
    expect(withoutCategorySplits(split, ["food", "lodging", "x"])).toBeNull();
  });
});

describe("peopleOf", () => {
  it("skips records that aren't people (PR #420 review)", () => {
    const mum = { id: "p-mum0000001", name: "Mum", addedBy: "u1" };
    expect(peopleOf({ people: [null, "Dana", { id: 3 }, mum] })).toEqual([mum]);
    expect(peopleOf({ people: "nope" })).toEqual([]);
    expect(activePeople({ people: [null, mum] as never })).toEqual([mum]);
  });
});

describe("a removed person whose balance reopened (PR #420 review)", () => {
  const mum = { id: "p-mum0000001", name: "Mum", addedBy: "u1", removed: true };
  const dana = { id: "p-dana000001", name: "Dana", addedBy: "u1" };
  const old = { id: "p-old0000001", name: "Old", addedBy: "u1", removed: true };
  it("shows in Manage again while they owe or are owed", () => {
    expect(peopleToShow({ people: [mum, dana, old] }, { [mum.id]: { CAD: -50 } })).toEqual([
      mum,
      dana,
    ]);
    expect(peopleToShow({ people: [mum, dana] }, {})).toEqual([dana]);
  });
  it("can be put back under the same id", () => {
    expect(withPersonRestored([mum, dana], mum.id)).toEqual([
      { id: mum.id, name: "Mum", addedBy: "u1" },
      dana,
    ]);
  });
  it("can't be put back while someone else has their name", () => {
    const newMum = { id: "p-mum0000002", name: "mum", addedBy: "u1" };
    expect(withPersonRestored([mum, dana, newMum], mum.id)).toBe("taken");
    // Once the other one is renamed (or removed), they can.
    expect(withPersonRestored([mum, dana, { ...newMum, removed: true }], mum.id)).not.toBe("taken");
  });
});
