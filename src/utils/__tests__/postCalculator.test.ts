import { describe, expect, it } from "vite-plus/test";
import { sumAllAmountsIn, sumAmountsIn } from "../postCalculator";

describe("sumAmountsIn", () => {
  it("sums symbol amounts for a lone currency, as before", () => {
    expect(sumAmountsIn("ramen ¥1,200 and coffee ¥450", "JPY")).toBe(1650);
    expect(sumAmountsIn("taxi $12.50, snack $3", "CAD")).toBe(15.5);
  });

  it("reads k and 万 suffixes", () => {
    expect(sumAmountsIn("rent ¥5万", "JPY")).toBe(50000);
    expect(sumAmountsIn("dinner ₩25k", "KRW")).toBe(25000);
  });

  it("reads the code form", () => {
    expect(sumAmountsIn("- ramen · food 1,200 JPY\n- tea · food 300 JPY", "JPY")).toBe(1500);
    expect(sumAmountsIn("- bus 2.75 CAD", "CAD")).toBe(2.75);
  });

  it("doesn't count a symbol and a code on the same amount twice", () => {
    expect(sumAmountsIn("ramen ¥1,200 JPY", "JPY")).toBe(1200);
  });

  it("ignores a shared symbol when another row uses it", () => {
    const text = "coffee $5 and - bus 3 CAD";
    expect(sumAmountsIn(text, "CAD", ["CAD", "USD"])).toBe(3);
    expect(sumAmountsIn(text, "USD", ["CAD", "USD"])).toBeUndefined();
  });

  it("keeps the symbol when the other rows don't share it", () => {
    expect(sumAmountsIn("coffee $5, onigiri 200 JPY", "USD", ["USD", "JPY"])).toBe(5);
  });

  it("doesn't read another currency's code-form amount as this symbol", () => {
    expect(sumAmountsIn("$5 CAD", "USD", ["USD"])).toBeUndefined();
  });

  it("subtracts a signed code-form refund, with or without a symbol", () => {
    expect(sumAmountsIn("lunch $20, refund -$5 CAD", "CAD")).toBe(15);
    expect(sumAmountsIn("lunch $20, refund $-5 CAD", "CAD")).toBe(15);
    expect(sumAmountsIn("refund -5 CAD", "CAD")).toBe(-5);
  });

  it("doesn't leave a symbol-and-code amount for another symbol currency", () => {
    expect(sumAmountsIn("refund -$5 CAD", "USD", ["USD"])).toBeUndefined();
  });

  it("multiplies decimal k and 万 shorthand", () => {
    expect(sumAmountsIn("dinner 2.5k KRW", "KRW")).toBe(2500);
    expect(sumAmountsIn("rent 2.5万 JPY", "JPY")).toBe(25000);
  });

  it("reads an amount that starts at its decimal point", () => {
    expect(sumAmountsIn("gum .50 CAD", "CAD")).toBe(0.5);
  });

  it("only treats real currency codes as labels", () => {
    expect(sumAmountsIn("$5 AND $3", "CAD")).toBe(8);
    expect(sumAmountsIn("lunch $10 CAD; ferry $30 HKD", "CAD")).toBe(10);
    expect(sumAmountsIn("ferry $30 HKD", "CAD")).toBeUndefined();
    expect(sumAmountsIn("coffee $4\nlunch $12\nALL DONE for today", "CAD")).toBe(16);
    expect(sumAmountsIn("tea 300\nJPY", "JPY")).toBeUndefined();
  });

  it("counts only the amount at the end of a pulled line", () => {
    const pulled = "**personal**\n- paid $5 cash · food — 5 CAD\n- 2 coffees · cafe — 8.50 CAD";
    expect(sumAmountsIn(pulled, "CAD")).toBe(13.5);
    expect(sumAmountsIn(`${pulled}\nlater: taxi $20`, "CAD")).toBe(33.5);
    expect(sumAmountsIn("- note 300 JPY · food — 1,200 JPY", "JPY")).toBe(1200);
  });

  it("counts every amount on a handwritten line", () => {
    expect(sumAmountsIn("coffee 5 CAD · 12 CAD", "CAD")).toBe(17);
    expect(sumAmountsIn("- coffee 5 CAD · 12 CAD", "CAD")).toBe(17);
    expect(sumAmountsIn("dinner 5 CAD — 12 CAD", "CAD")).toBe(17);
  });

  it("returns undefined when nothing matches", () => {
    expect(sumAmountsIn("a quiet day", "JPY")).toBeUndefined();
  });
});

describe("sumAllAmountsIn", () => {
  it("totals every row's currency at once", () => {
    const rows = [
      { currency: "JPY" as const, amount: 0 },
      { currency: "USD" as const, amount: 0 },
    ];
    expect(sumAllAmountsIn("ramen 1,200 JPY, taxi 12.50 USD, tea 300 JPY", rows)).toEqual([
      { currency: "JPY", amount: 1500 },
      { currency: "USD", amount: 12.5 },
    ]);
  });

  it("keeps a row's amount when the text has none for it", () => {
    const rows = [
      { currency: "JPY" as const, amount: 800 },
      { currency: "EUR" as const, amount: 4 },
    ];
    expect(sumAllAmountsIn("coffee €3.50", rows)).toEqual([
      { currency: "JPY", amount: 800 },
      { currency: "EUR", amount: 3.5 },
    ]);
  });

  it("adds a row for a currency the text names unmistakably, after the others", () => {
    const rows = [{ currency: "JPY" as const, amount: 0 }];
    expect(sumAllAmountsIn("¥1,000 lunch, then 5 EUR and £2 at the airport", rows)).toEqual([
      { currency: "JPY", amount: 1000 },
      { currency: "EUR", amount: 5 },
      { currency: "GBP", amount: 2 },
    ]);
  });

  it("never adds a row from a symbol several currencies share", () => {
    const rows = [{ currency: "EUR" as const, amount: 0 }];
    expect(sumAllAmountsIn("taxi $12 and ramen ¥900", rows)).toEqual([
      { currency: "EUR", amount: 0 },
    ]);
  });
});
