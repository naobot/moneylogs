import { describe, expect, it } from "vite-plus/test";
import {
  reviewFrom,
  reviewYearIn,
  statsReviewYear,
  withoutReview,
  withReview,
} from "../reviewLinks";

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

  it("offers a period's own year once open, else the one just out in its season", () => {
    // A 2026 period from 24 Dec on; not before.
    expect(statsReviewYear(2026, "2026-12-24")).toBe(2026);
    expect(statsReviewYear(2026, "2026-12-23")).toBeNull();
    // January's stats point back at the year just reviewed, until the season ends.
    expect(statsReviewYear(2027, "2027-01-15")).toBe(2026);
    expect(statsReviewYear(2027, "2027-02-01")).toBeNull();
    // Any past year with a review keeps it in its stats.
    expect(statsReviewYear(2025, "2027-06-01")).toBe(2025);
    // Years before reviews existed have none, even in the season.
    expect(statsReviewYear(2023, "2027-01-15")).toBeNull();
  });

  it("knows the dashboard as a place it was opened from", () => {
    expect(reviewFrom({ reviewFrom: "dashboard" })).toBe("dashboard");
  });
});
