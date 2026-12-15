import { describe, it, expect } from "vite-plus/test";
import { countNoSpendDays, formatDayCount } from "../noSpendDays";

const post = (authorId: string, dayKey: string, amounts: Record<string, number>) => ({
  authorId,
  dayKey,
  amounts,
});

describe("countNoSpendDays", () => {
  it("splits one person's days into no spend, spent and no post", () => {
    const counts = countNoSpendDays(
      [
        post("a", "d1", { JPY: 500 }),
        post("a", "d2", { JPY: 0 }),
        post("a", "d3", { JPY: 0 }),
        post("a", "d3", { KRW: 1000 }),
      ],
      5,
    );
    expect(counts).toEqual({ noSpend: 1, spent: 2, noPost: 2, members: 1 });
  });

  it("treats every currency together", () => {
    // Nothing in JPY, but spent in KRW: not a no-spend day.
    expect(countNoSpendDays([post("a", "d1", { JPY: 0, KRW: 2000 })], 1).noSpend).toBe(0);
  });

  it("counts a refund-only day as no spend", () => {
    expect(countNoSpendDays([post("a", "d1", { CAD: -20 })], 1).noSpend).toBe(1);
  });

  it("ignores posts without any amount", () => {
    expect(countNoSpendDays([post("a", "d1", {})], 3)).toEqual({
      noSpend: 0,
      spent: 0,
      noPost: 3,
      members: 0,
    });
  });

  it("averages a group's members instead of pooling their days", () => {
    const counts = countNoSpendDays(
      [post("a", "d1", { CAD: 10 }), post("a", "d2", { CAD: 0 }), post("b", "d1", { CAD: 0 })],
      4,
    );
    expect(counts).toEqual({ noSpend: 1, spent: 0.5, noPost: 2.5, members: 2 });
  });

  it("never counts fewer than zero days without a post", () => {
    const posts = ["d1", "d2", "d3"].map((d) => post("a", d, { CAD: 0 }));
    expect(countNoSpendDays(posts, 2).noPost).toBe(0);
  });
});

describe("formatDayCount", () => {
  it("keeps whole numbers and rounds averages to one decimal", () => {
    expect(formatDayCount(3)).toBe("3");
    expect(formatDayCount(7 / 3)).toBe("2.3");
  });
});
