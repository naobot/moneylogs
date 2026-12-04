import { describe, expect, it } from "vite-plus/test";
import type { NoteSuggestion } from "@/types/ledger";
import { matchNotes } from "../noteSuggest";

const s = (note: string, over: Partial<NoteSuggestion> = {}): [string, NoteSuggestion] => [
  note.toLowerCase(),
  { note, categoryId: "food", count: 1, lastDate: "2026-12-01", ...over },
];

const notes = Object.fromEntries([
  s("Coffee", { count: 9 }),
  s("Iced coffee", { count: 20 }),
  s("Cocoa", { count: 2 }),
  s("Decoration"),
  s("Coconut", { count: 2, lastDate: "2026-12-03" }),
  s("Refund", { kind: "credit" }),
]);

const names = (typed: string, credit = false) =>
  matchNotes(notes, typed, credit).map((n) => n.note);

describe("matchNotes", () => {
  it("lists prefixes, then word starts, then anywhere", () => {
    expect(names("co")).toEqual(["Coffee", "Coconut", "Cocoa", "Iced coffee", "Decoration"]);
  });

  it("ranks by use, then recency", () => {
    expect(names("coc")).toEqual(["Coconut", "Cocoa"]);
  });

  it("ignores case, accents and stray spaces", () => {
    expect(names("  CÓF")).toEqual(["Coffee", "Iced coffee"]);
  });

  it("leaves out the note exactly as typed", () => {
    expect(names("coffee")).toEqual(["Iced coffee"]);
  });

  it("only offers notes logged the same way", () => {
    expect(names("re")).toEqual([]);
    expect(names("re", true)).toEqual(["Refund"]);
  });

  it("offers nothing before typing, and at most the limit", () => {
    expect(names("  ")).toEqual([]);
    expect(matchNotes(notes, "c", false, 2)).toHaveLength(2);
  });
});
