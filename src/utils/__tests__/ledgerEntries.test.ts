import { describe, it, expect } from "vite-plus/test";
import {
  defaultEntryDate,
  formatEntryAmount,
  formatTotals,
  groupEntriesByDay,
  orderedCurrencies,
  parseAmount,
  planMove,
  positionBetween,
  sortEntries,
  sumByCurrency,
} from "@/utils/ledgerEntries";
import { entryFields } from "@/hooks/useLedgerEntryQuery";
import { LedgerEntry } from "@/types/ledger";
import { vi } from "vite-plus/test";

vi.mock("@/config/firebase-config", () => ({ db: {} }));

const ts = (ms: number | null) => (ms === null ? null : { toMillis: () => ms });
const entry = (
  id: string,
  date: string,
  amount: number,
  currency = "JPY",
  createdAt: number | null = 0,
): LedgerEntry =>
  ({ id, date, month: date.slice(0, 7), amount, currency, createdAt: ts(createdAt) }) as never;

describe("sortEntries", () => {
  it("orders newest day first, then most recently added within a day", () => {
    const sorted = sortEntries([
      entry("a", "2026-11-01", 1, "JPY", 10),
      entry("b", "2026-11-03", 1, "JPY", 5),
      entry("c", "2026-11-01", 1, "JPY", 20),
    ]);
    expect(sorted.map((e) => e.id)).toEqual(["b", "c", "a"]);
  });

  it("keeps a just-added entry (pending timestamp) at the top of its day", () => {
    const sorted = sortEntries([
      entry("old", "2026-11-01", 1, "JPY", 99),
      entry("new", "2026-11-01", 1, "JPY", null),
    ]);
    expect(sorted[0].id).toBe("new");
  });

  it("puts a dragged entry where its position says, among unmoved ones", () => {
    const moved = { ...entry("moved", "2026-11-01", 1, "JPY", 30), position: 15 };
    const sorted = sortEntries([
      entry("a", "2026-11-01", 1, "JPY", 10),
      entry("b", "2026-11-01", 1, "JPY", 20),
      moved,
    ]);
    expect(sorted.map((e) => e.id)).toEqual(["b", "moved", "a"]);
  });

  it("keeps a moved entry within its own day", () => {
    const moved = { ...entry("moved", "2026-11-01", 1, "JPY", 1), position: 1e15 };
    const sorted = sortEntries([entry("later", "2026-11-02", 1, "JPY", 0), moved]);
    expect(sorted.map((e) => e.id)).toEqual(["later", "moved"]);
  });

  it("orders two pending entries by id rather than leaving them unsorted", () => {
    const sorted = sortEntries([
      entry("y", "2026-11-01", 1, "JPY", null),
      entry("x", "2026-11-01", 1, "JPY", null),
    ]);
    expect(sorted.map((e) => e.id)).toEqual(["x", "y"]);
  });
});

describe("positionBetween", () => {
  const at = (createdAt: number | null, position?: number) => ({
    createdAt: ts(createdAt),
    ...(position === undefined ? {} : { position }),
  });

  it("goes halfway between its new neighbours' ranks", () => {
    expect(positionBetween(at(20), at(10))).toBe(15);
    expect(positionBetween(at(20, 12), at(10))).toBe(11);
  });

  it("steps past the end entry at the top or the bottom", () => {
    expect(positionBetween(undefined, at(20))).toBe(21);
    expect(positionBetween(at(10), undefined)).toBe(9);
    expect(positionBetween(undefined, undefined)).toBeUndefined();
  });

  it("treats a pending neighbour as added now", () => {
    vi.spyOn(Date, "now").mockReturnValue(100);
    expect(positionBetween(at(null), at(50))).toBe(75);
    vi.restoreAllMocks();
  });

  it("sorts the moved entry between the two it was dropped between", () => {
    const a = entry("a", "2026-11-01", 1, "JPY", 30);
    const b = entry("b", "2026-11-01", 1, "JPY", 20);
    const c = { ...entry("c", "2026-11-01", 1, "JPY", 10) };
    // Drag c (the bottom) between a and b.
    c.position = positionBetween(a, b);
    expect(sortEntries([a, b, c]).map((e) => e.id)).toEqual(["a", "c", "b"]);
  });
});

describe("planMove", () => {
  const e = (id: string, createdAt: number, authorUid = "me", position?: number) =>
    ({
      ...entry(id, "2026-11-01", 1, "JPY", createdAt),
      authorUid,
      ...(position === undefined ? {} : { position }),
    }) as LedgerEntry;
  const mine = (x: LedgerEntry) => x.authorUid === "me";
  // Apply the writes and sort, as the next snapshot would.
  const after = (order: LedgerEntry[], to: number) => {
    const writes = planMove(order, to, mine);
    if (!writes) return null;
    const ids = sortEntries(
      order.map((x) => (writes.has(x.id) ? { ...x, position: writes.get(x.id) } : x)),
    ).map((x) => x.id);
    return { ids, written: [...writes.keys()].sort() };
  };

  it("writes only the moved entry when there's room", () => {
    // c dragged from the bottom to between a and b.
    expect(after([e("a", 30), e("c", 10), e("b", 20)], 1)).toEqual({
      ids: ["a", "c", "b"],
      written: ["c"],
    });
  });

  // The regression: a CSV import writes its entries in one batch, so they share a
  // createdAt and nothing fits strictly between two of them.
  it("re-spaces your own entries when the neighbours tie", () => {
    const order = [e("i1", 50), e("m", 10), e("i2", 50), e("i3", 50)];
    expect(sortEntries([e("i1", 50), e("i2", 50), e("i3", 50)]).map((x) => x.id)).toEqual([
      "i1",
      "i2",
      "i3",
    ]);
    expect(after(order, 1)).toEqual({
      ids: ["i1", "m", "i2", "i3"],
      written: ["i1", "i2", "i3", "m"],
    });
  });

  it("re-spaces when repeated drops into one gap run out of precision", () => {
    const top = 1_765_000_000_000;
    const a = e("a", top);
    const b = e("b", top - 1);
    let below = b;
    // Keep dropping a new entry just above the last one, under a.
    for (let i = 0; i < 60; i++) {
      const x = e(`x${i}`, 0);
      const order = [a, x, below];
      const result = after(order, 1);
      expect(result?.ids.slice(0, 3)).toEqual(["a", x.id, below.id]);
      const writes = planMove(order, 1, mine)!;
      a.position = writes.get("a") ?? a.position;
      below = { ...below, position: writes.get(below.id) ?? below.position } as LedgerEntry;
      x.position = writes.get(x.id);
      below = x;
    }
  });

  it("only re-spaces entries you can write, leaving others' in place", () => {
    // Theirs t1/t2 tie; your m1 sits above, m2 is dropped just under t1.
    const order = [e("m1", 90), e("t1", 50, "them"), e("m2", 10), e("t2", 50, "them")];
    expect(planMove(order, 2, mine)).toBeNull();
    const roomy = [e("t1", 60, "them"), e("m2", 10), e("m3", 60), e("t2", 40, "them")];
    expect(after(roomy, 1)).toEqual({ ids: ["t1", "m2", "m3", "t2"], written: ["m2", "m3"] });
  });

  it("refuses a drop between two of someone else's entries that tie", () => {
    expect(planMove([e("t1", 50, "them"), e("m", 10), e("t2", 50, "them")], 1, mine)).toBeNull();
  });
});

describe("sumByCurrency and formatting", () => {
  it("sums per currency without floating point noise", () => {
    const totals = sumByCurrency([
      entry("a", "2026-11-01", 0.1, "CAD"),
      entry("b", "2026-11-01", 0.2, "CAD"),
      entry("c", "2026-11-01", 1200, "JPY"),
    ]);
    expect(totals).toEqual({ CAD: 0.3, JPY: 1200 });
  });

  it("orders currencies like the currency pickers and formats them", () => {
    const totals = { CAD: 45.5, JPY: 12000 };
    expect(orderedCurrencies(totals)).toEqual(["JPY", "CAD"]);
    expect(formatTotals(totals)).toBe("12,000 JPY · 45.5 CAD");
    expect(formatTotals({})).toBe("");
  });
});

describe("groupEntriesByDay", () => {
  it("groups by day with per-currency subtotals", () => {
    const days = groupEntriesByDay([
      entry("a", "2026-11-01", 100),
      entry("b", "2026-11-08", 5, "CAD"),
      entry("c", "2026-11-01", 250),
      entry("d", "2026-11-08", 300),
    ]);
    expect(days.map((d) => d.date)).toEqual(["2026-11-08", "2026-11-01"]);
    expect(days[0].label).toBe("Sun 8 Nov");
    expect(days[0].subtotals).toEqual({ CAD: 5, JPY: 300 });
    expect(days[1].subtotals).toEqual({ JPY: 350 });
    expect(days[1].entries.map((e) => e.id).sort()).toEqual(["a", "c"]);
  });
});

describe("credits in the entry list", () => {
  const credit = (e: LedgerEntry, categoryId = "food") =>
    ({ ...e, kind: "credit", categoryId }) as LedgerEntry;

  it("nets refunds off a day's subtotal and leaves income out", () => {
    const days = groupEntriesByDay([
      { ...entry("a", "2026-11-01", 1000), categoryId: "food" } as LedgerEntry,
      credit(entry("b", "2026-11-01", 200)),
      credit(entry("c", "2026-11-01", 50000), "__income"),
      credit(entry("d", "2026-11-02", 9000), "__income"),
    ]);
    expect(days.find((d) => d.date === "2026-11-01")!.subtotals).toEqual({ JPY: 800 });
    expect(days.find((d) => d.date === "2026-11-02")!.subtotals).toEqual({});
  });

  it("marks money in with a plus", () => {
    expect(formatEntryAmount(credit(entry("a", "2026-11-01", 1200)))).toBe("+1,200 JPY");
    expect(formatEntryAmount(entry("b", "2026-11-01", 1200))).toBe("1,200 JPY");
  });

  it("stores a credit's kind and leaves spending without one", () => {
    const input = { amount: 5, currency: "CAD" as const, categoryId: "food", date: "2026-11-01" };
    expect(entryFields({ ...input, kind: "credit" }).kind).toBe("credit");
    expect("kind" in entryFields(input)).toBe(false);
  });
});

describe("defaultEntryDate", () => {
  it("uses today in the current month", () => {
    expect(defaultEntryDate("2026-11", "2026-11-08")).toBe("2026-11-08");
  });

  it("uses the last day of a past month and the first of a future one", () => {
    expect(defaultEntryDate("2026-02", "2026-11-08")).toBe("2026-02-28");
    expect(defaultEntryDate("2026-12", "2026-11-08")).toBe("2026-12-01");
  });
});

describe("parseAmount", () => {
  it("accepts plain, comma-grouped and decimal amounts", () => {
    expect(parseAmount("1200")).toBe(1200);
    expect(parseAmount(" 1,200 ")).toBe(1200);
    expect(parseAmount("3.5")).toBe(3.5);
    expect(parseAmount(".5")).toBe(0.5);
    expect(parseAmount("4.")).toBe(4);
  });

  it("rejects anything else", () => {
    for (const bad of ["", "abc", "1.2.3", "-5", "1e3", "$5"]) {
      expect(parseAmount(bad)).toBeNaN();
    }
  });
});

describe("entryFields", () => {
  it("derives the month and trims the note", () => {
    expect(
      entryFields({
        amount: 5,
        currency: "CAD",
        categoryId: "food",
        date: "2026-11-08",
        note: "  Lunch ",
      }),
    ).toEqual({
      amount: 5,
      currency: "CAD",
      categoryId: "food",
      date: "2026-11-08",
      month: "2026-11",
      note: "Lunch",
    });
  });

  it("omits a blank note", () => {
    expect(
      entryFields({
        amount: 5,
        currency: "CAD",
        categoryId: "food",
        date: "2026-11-08",
        note: "   ",
      }),
    ).not.toHaveProperty("note");
  });
});
