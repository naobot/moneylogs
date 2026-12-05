import { describe, it, expect } from "vite-plus/test";
import {
  applyRecount,
  buildSuggestions,
  capSuggestions,
  keepsSuggestions,
  MAX_VARIANTS,
  noteKey,
  notesToRecount,
  NoteSuggestions,
} from "./noteSuggestionsPlan";
import { normaliseText } from "../../src/utils/normaliseText";

const entry = (over: Record<string, unknown> = {}) => ({
  note: "Coffee",
  categoryId: "food",
  date: "2026-12-01",
  authorUid: "u1",
  ...over,
});

const at = (ms: number) => ({ toMillis: () => ms });

describe("noteKey", () => {
  it("matches the client's normaliseText", () => {
    for (const s of [
      "Café  Latte",
      "Xi’an-noodles",
      "Straße",
      "  BÆR. ",
      "foo_bar/baz",
      "라면 김밥",
    ]) {
      expect(noteKey(s)).toBe(normaliseText(s));
    }
  });

  it("drops Latin accents only, keeping other scripts' words whole", () => {
    expect(noteKey("Crème brûlée")).toBe("creme brulee");
    expect(noteKey("Ñandú")).toBe("nandu");
    expect(noteKey("라면")).toBe("라면");
    expect(noteKey("パン")).toBe("パン");
    expect(noteKey("パン")).not.toBe(noteKey("ハン"));
    expect(noteKey("चाय")).toBe("चाय");
  });
});

describe("notesToRecount", () => {
  it("recounts the note a new entry uses, by its spelling", () => {
    expect(notesToRecount({}, undefined, entry(), "u1")).toEqual([
      { key: "coffee", variants: ["Coffee"] },
    ]);
  });

  it("looks a note up by every spelling the doc knows, plus the entry's", () => {
    const notes: NoteSuggestions = {
      coffee: {
        note: "coffee",
        categoryId: "food",
        count: 2,
        lastDate: "2026-11-01",
        variants: ["coffee"],
      },
    };
    expect(notesToRecount(notes, undefined, entry({ note: "COFFEE" }), "u1")).toEqual([
      { key: "coffee", variants: ["coffee", "COFFEE"] },
    ]);
  });

  it("recounts both notes when an edit changes one into the other", () => {
    expect(notesToRecount({}, entry(), entry({ note: "Tea" }), "u1")).toEqual([
      { key: "coffee", variants: ["Coffee"] },
      { key: "tea", variants: ["Tea"] },
    ]);
  });

  it("recounts on a delete, and on a category, kind or date change", () => {
    expect(notesToRecount({}, entry(), undefined, "u1")).toHaveLength(1);
    expect(notesToRecount({}, entry(), entry({ categoryId: "x" }), "u1")).toHaveLength(1);
    expect(notesToRecount({}, entry(), entry({ kind: "credit" }), "u1")).toHaveLength(1);
    expect(notesToRecount({}, entry(), entry({ date: "2026-12-02" }), "u1")).toHaveLength(1);
  });

  it("skips changes a suggestion doesn't show (an amount, an author's name)", () => {
    expect(notesToRecount({}, entry(), entry({ amount: 9, authorName: "x" }), "u1")).toEqual([]);
  });

  it("ignores other authors and empty notes", () => {
    expect(notesToRecount({}, undefined, entry({ authorUid: "u2" }), "u1")).toEqual([]);
    expect(notesToRecount({}, undefined, entry({ note: "  " }), "u1")).toEqual([]);
    expect(notesToRecount({}, undefined, entry({ note: undefined }), "u1")).toEqual([]);
  });

  it("keeps at most MAX_VARIANTS spellings, always the entry's own", () => {
    const many = Array.from({ length: MAX_VARIANTS }, (_, i) => `coffee${" ".repeat(i)}`);
    const notes: NoteSuggestions = {
      coffee: { note: "coffee", categoryId: "f", count: 1, lastDate: "2026-01-01", variants: many },
    };
    const [{ variants }] = notesToRecount(notes, undefined, entry({ note: "COFFEE" }), "u1");
    expect(variants).toHaveLength(MAX_VARIANTS);
    expect(variants.at(-1)).toBe("COFFEE");
  });
});

describe("applyRecount", () => {
  it("takes the latest entry's wording, category and kind with the count", () => {
    const next = applyRecount({}, "coffee", ["Coffee", "coffee"], {
      count: 3,
      latest: entry({ note: "coffee ", categoryId: "drinks", kind: "credit" }),
    });
    expect(next.coffee).toEqual({
      note: "coffee",
      categoryId: "drinks",
      kind: "credit",
      count: 3,
      lastDate: "2026-12-01",
      variants: ["Coffee", "coffee"],
    });
  });

  it("drops a note with no entries left", () => {
    const notes = applyRecount({}, "coffee", ["Coffee"], { count: 1, latest: entry() });
    expect(applyRecount(notes, "coffee", ["Coffee"], { count: 0, latest: null })).toEqual({});
  });

  // Devin review on #373: events arrive in any order. A recount reads the entries there
  // now, so whichever event is handled last, the result is the same.
  it("a delete handled before its create leaves nothing", () => {
    // The delete's recount finds no entry; so does the late create's.
    let notes = applyRecount({}, "taxi", ["Taxi"], { count: 0, latest: null });
    notes = applyRecount(notes, "taxi", ["Taxi"], { count: 0, latest: null });
    expect(notes).toEqual({});
  });

  it("deleting a note's latest entry hands its details to the one before", () => {
    // Coffee as Food spending, then a later coffee refund under Drinks, which is deleted:
    // the recount finds only the Food one.
    const notes = applyRecount({}, "coffee", ["Coffee"], {
      count: 2,
      latest: entry({ categoryId: "drinks", kind: "credit", date: "2026-12-05" }),
    });
    const after = applyRecount(notes, "coffee", ["Coffee"], { count: 1, latest: entry() });
    expect(after.coffee).toEqual({
      note: "Coffee",
      categoryId: "food",
      count: 1,
      lastDate: "2026-12-01",
      variants: ["Coffee"],
    });
  });
});

describe("capSuggestions", () => {
  it("keeps the most recent, then most used", () => {
    const s = (count: number, lastDate: string) => ({
      note: "x",
      categoryId: "c",
      count,
      lastDate,
      variants: ["x"],
    });
    const notes: NoteSuggestions = {
      a: s(9, "2026-01-01"),
      b: s(1, "2026-02-01"),
      c: s(5, "2026-02-01"),
    };
    expect(Object.keys(capSuggestions(notes, 2)).sort()).toEqual(["b", "c"]);
    expect(Object.keys(capSuggestions(notes, 1))).toEqual(["c"]);
  });
});

describe("keepsSuggestions", () => {
  it("only for members of a log that isn't being deleted", () => {
    expect(keepsSuggestions({ memberUids: ["u1", "u2"] }, "u1")).toBe(true);
    expect(keepsSuggestions({ memberUids: ["u2"] }, "u1")).toBe(false);
    expect(keepsSuggestions({ memberUids: ["u1"], deleting: true }, "u1")).toBe(false);
    expect(keepsSuggestions({}, "u1")).toBe(false);
    expect(keepsSuggestions(undefined, "u1")).toBe(false);
  });
});

describe("buildSuggestions", () => {
  it("builds one author's notes, each from its latest entry", () => {
    const built = buildSuggestions(
      [
        entry({ date: "2026-12-03", categoryId: "early", createdAt: at(1) }),
        entry({ date: "2026-12-03", note: "coffee", categoryId: "latest", createdAt: at(2) }),
        entry({ date: "2026-12-01" }),
        entry({ authorUid: "u2", note: "Rent" }),
        entry({ note: "" }),
      ],
      "u1",
    );
    expect(built).toEqual({
      coffee: {
        note: "coffee",
        categoryId: "latest",
        count: 3,
        lastDate: "2026-12-03",
        variants: ["Coffee", "coffee"],
      },
    });
  });
});
