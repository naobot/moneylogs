import { describe, it, expect } from "vite-plus/test";

import { shortMonthName, spentIn, spentText } from "../lastMonthSpent";

describe("lastMonthSpent", () => {
  it("lists what was spent, leaving out currencies with nothing", () => {
    expect(spentText({ JPY: 65200, EUR: 0, CAD: 40 })).toBe("65,200 JPY · 40 CAD");
    expect(spentText({ JPY: 0 })).toBe("nothing");
    expect(spentText(undefined)).toBe("nothing");
  });

  it("gives one currency's spending", () => {
    expect(spentIn({ JPY: 65200 }, "JPY")).toBe("65,200 JPY");
    expect(spentIn({ JPY: 65200 }, "EUR")).toBe("nothing");
  });

  it("names the month short", () => {
    expect(shortMonthName("2026-11")).toBe("nov");
  });
});
