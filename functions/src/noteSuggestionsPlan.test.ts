import { describe, it, expect } from "vite-plus/test";
import {
  applyEntryChange,
  buildSuggestions,
  capSuggestions,
  keepsSuggestions,
  noteKey,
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

describe("noteKey", () => {
  it("matches the client's normaliseText", () => {
    for (const s of ["Café  Latte", "Xi’an-noodles", "Straße", "  BÆR. ", "foo_bar/baz"]) {
      expect(noteKey(s)).toBe(normaliseText(s));
    }
  });
});

describe("applyEntryChange", () => {
  it("adds a new note", () => {
    expect(applyEntryChange({}, undefined, entry(), "u1")).toEqual({
      coffee: { note: "Coffee", categoryId: "food", count: 1, lastDate: "2026-12-01" },
    });
  });

  it("counts again and takes the latest wording, category and kind", () => {
    const one = applyEntryChange({}, undefined, entry(), "u1")!;
    const two = applyEntryChange(
      one,
      undefined,
      entry({ note: "coffee ", categoryId: "treats", date: "2026-12-02", kind: "credit" }),
      "u1",
    );
    expect(two).toEqual({
      coffee: {
        note: "coffee",
        categoryId: "treats",
        kind: "credit",
        count: 2,
        lastDate: "2026-12-02",
      },
    });
  });

  it("an older use only counts", () => {
    const one = applyEntryChange({}, undefined, entry(), "u1")!;
    const two = applyEntryChange(
      one,
      undefined,
      entry({ categoryId: "x", date: "2026-11-01" }),
      "u1",
    );
    expect(two?.coffee).toEqual({ ...one.coffee, count: 2 });
  });

  it("deleting drops the count, then the note", () => {
    const notes: NoteSuggestions = {
      coffee: { note: "Coffee", categoryId: "food", count: 2, lastDate: "2026-12-01" },
    };
    const one = applyEntryChange(notes, entry(), undefined, "u1")!;
    expect(one.coffee.count).toBe(1);
    expect(applyEntryChange(one, entry(), undefined, "u1")).toEqual({});
  });

  it("moves a count when the note is edited", () => {
    const notes = applyEntryChange({}, undefined, entry(), "u1")!;
    const edited = applyEntryChange(notes, entry(), entry({ note: "Tea" }), "u1");
    expect(edited).toEqual({
      tea: { note: "Tea", categoryId: "food", count: 1, lastDate: "2026-12-01" },
    });
  });

  it("takes a new category on an edit of the latest use", () => {
    const notes = applyEntryChange({}, undefined, entry(), "u1")!;
    expect(applyEntryChange(notes, entry(), entry({ categoryId: "drinks" }), "u1")?.coffee).toEqual(
      { note: "Coffee", categoryId: "drinks", count: 1, lastDate: "2026-12-01" },
    );
  });

  it("ignores changes that don't touch the suggestion", () => {
    expect(applyEntryChange({}, entry(), { ...entry(), amount: 9 } as never, "u1")).toBeNull();
  });

  it("ignores other authors, empty notes and scheduled entries", () => {
    expect(applyEntryChange({}, undefined, entry({ authorUid: "u2" }), "u1")).toBeNull();
    expect(applyEntryChange({}, undefined, entry({ note: "  " }), "u1")).toBeNull();
    expect(applyEntryChange({}, undefined, entry({ note: undefined }), "u1")).toBeNull();
    expect(applyEntryChange({}, undefined, entry({ scheduleId: "s1" }), "u1")).toBeNull();
  });
});

describe("capSuggestions", () => {
  it("keeps the most recent, then most used", () => {
    const notes: NoteSuggestions = {
      a: { note: "a", categoryId: "c", count: 9, lastDate: "2026-01-01" },
      b: { note: "b", categoryId: "c", count: 1, lastDate: "2026-02-01" },
      c: { note: "c", categoryId: "c", count: 5, lastDate: "2026-02-01" },
    };
    expect(Object.keys(capSuggestions(notes, 2)).sort()).toEqual(["b", "c"]);
    expect(Object.keys(capSuggestions(notes, 1))).toEqual(["c"]);
  });
});

describe("buildSuggestions", () => {
  it("builds each author's notes, ending on the latest use", () => {
    const built = buildSuggestions([
      entry({ date: "2026-12-03", categoryId: "latest" }),
      entry({ date: "2026-12-01" }),
      entry({ authorUid: "u2", note: "Rent" }),
      entry({ note: "" }),
    ]);
    expect(built.get("u1")).toEqual({
      coffee: { note: "Coffee", categoryId: "latest", count: 2, lastDate: "2026-12-03" },
    });
    expect(Object.keys(built.get("u2")!)).toEqual(["rent"]);
  });
});

describe("keepsSuggestions", () => {
  it("only for current members", () => {
    expect(keepsSuggestions({ memberUids: ["u1", "u2"] }, "u1")).toBe(true);
    expect(keepsSuggestions({ memberUids: ["u2"] }, "u1")).toBe(false);
    expect(keepsSuggestions({}, "u1")).toBe(false);
    expect(keepsSuggestions(undefined, "u1")).toBe(false);
  });
});
