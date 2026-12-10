import { describe, expect, it } from "vite-plus/test";
import type { Ledger, LedgerPerson } from "@/types/ledger";
import {
  activePeople,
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
