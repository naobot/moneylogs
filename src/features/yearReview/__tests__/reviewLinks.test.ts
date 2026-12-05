import { describe, expect, it } from "vite-plus/test";
import { reviewFrom, reviewYearIn, withoutReview, withReview } from "../reviewLinks";

describe("review links", () => {
  it("adds and removes the review, keeping the page's own params", () => {
    expect(withReview("?year=2026", 2026)).toBe("?year=2026&review=2026");
    expect(withReview("", 2026)).toBe("?review=2026");
    expect(withoutReview("?year=2026&review=2026")).toBe("?year=2026");
    expect(withoutReview("?review=2026")).toBe("");
  });

  it("reads only a four-digit year", () => {
    expect(reviewYearIn("?review=2026")).toBe(2026);
    expect(reviewYearIn("?review=26")).toBeNull();
    expect(reviewYearIn("?review=")).toBeNull();
    expect(reviewYearIn("")).toBeNull();
  });

  it("says where it was opened from, a link unless the state says otherwise", () => {
    expect(reviewFrom({ reviewFrom: "stats" })).toBe("stats");
    expect(reviewFrom({ reviewFrom: "popup" })).toBe("popup");
    expect(reviewFrom({ reviewFrom: "nope" })).toBe("link");
    expect(reviewFrom(null)).toBe("link");
  });
});
