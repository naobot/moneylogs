import { describe, expect, it } from "vite-plus/test";
import { noteTerms, topHabits } from "./noteKeywords";

const keys = (note: string) => noteTerms(note).map((t) => t.key);

describe("noteTerms", () => {
  it("takes content words and neighbouring pairs, folded", () => {
    expect(keys("Iced Café w/ Sam")).toEqual(["iced", "cafe", "iced cafe", "sam"]);
  });

  it("drops glue words, numbers and short words, breaking phrases there", () => {
    expect(keys("coffee and 2 donuts")).toEqual(["coffee", "donuts"]);
    expect(keys("tea x3")).toEqual(["tea"]);
  });

  it("splits languages written without spaces", () => {
    // Particles and okurigana drop out; a lone kanji stays (it can be a word: 茶, 肉).
    expect(keys("コーヒーを買った")).toEqual(["コーヒー", "買"]);
    expect(keys("お茶")).toEqual(["お茶"]);
    expect(keys("라면")).toEqual(["라면"]);
  });
});

describe("topHabits", () => {
  it("counts a word wherever it sits in the note", () => {
    const habits = topHabits(["coffee", "Coffee", "iced coffee", "coffee w/ sam", "bus", "bus"], 3);
    expect(habits[0]).toEqual({
      term: "coffee",
      count: 4,
      examples: ["iced coffee", "coffee w/ sam"],
    });
    expect(habits[1]).toMatchObject({ term: "bus", count: 2 });
  });

  it("keeps a phrase whose words nearly always come together", () => {
    const habits = topHabits(
      ["bubble tea", "Bubble tea", "bubble tea w/ jo", "bubble tea", "green tea"],
      2,
    );
    expect(habits[0]).toMatchObject({ term: "bubble tea", count: 4 });
    // "tea" alone (5) isn't shown again inside the phrase's words.
    expect(habits.map((h) => h.term)).not.toContain("tea");
  });

  it("never repeats a word across picks, but doesn't confuse words that contain others", () => {
    const habits = topHabits(["tea", "tea", "tea", "steak", "steak", "iced tea"], 3);
    // "iced tea" isn't picked again inside "tea"; "iced" alone still can be.
    expect(habits.map((h) => h.term)).toEqual(["tea", "steak", "iced"]);
  });

  it("is empty with no usable notes", () => {
    expect(topHabits(["", "  ", "12", "a"], 3)).toEqual([]);
  });
});
