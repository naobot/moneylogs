import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { act, ReactNode } from "react";
import { createRoot, Root } from "react-dom/client";
import { getByRole } from "@testing-library/dom";
import BudgetMeter, { MeterSegment } from "@/components/Meter";
import { DEFAULT_DISPLAY_PREFS } from "@/utils/displayPrefs";
import { budgetMeterSegments, BudgetRow } from "@/utils/ledgerStats";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const render = (ui: ReactNode) => act(() => root.render(ui));
const yen = (n: number) => `¥ ${n.toLocaleString("en")}`;
const SEGMENTS: MeterSegment[] = [
  { id: "food", label: "food", amount: 30000, slot: 0 },
  { id: "rent", label: "rent", amount: 20000, slot: 1 },
  { id: "__rest", label: "other categories", amount: 10000, slot: "rest" },
];

describe("BudgetMeter", () => {
  it("is a meter of spent against budget, its segments sized against the budget", () => {
    render(
      <BudgetMeter
        budget={100000}
        spent={60000}
        segments={SEGMENTS}
        format={yen}
        label="JPY budget used"
      />,
    );
    const meter = getByRole(container, "meter", { name: "JPY budget used" });
    expect(meter).toHaveAttribute("aria-valuenow", "60000");
    expect(meter).toHaveAttribute("aria-valuetext", "¥ 60,000 of ¥ 100,000");
    const widths = Array.from(container.querySelectorAll<HTMLElement>(".Meter__segment")).map(
      (s) => s.style.width,
    );
    expect(widths).toEqual(["30%", "20%", "10%"]);
    expect(container.querySelector(".Meter__pct")).toHaveTextContent("60%");
    expect(container.querySelector(".Meter")).not.toHaveClass("Meter--over");
  });

  it("names each segment with its category, share of spending and amount", () => {
    render(
      <BudgetMeter budget={100000} spent={60000} segments={SEGMENTS} format={yen} label="m" />,
    );
    expect(getByRole(container, "button", { name: "food: 50%, ¥ 30,000" })).toHaveClass(
      "chart-fill-0",
    );
    expect(getByRole(container, "button", { name: "other categories: 17%, ¥ 10,000" })).toHaveClass(
      "chart-fill-rest",
    );
  });

  it("over budget, fills the track with what was spent and marks itself over", () => {
    render(<BudgetMeter budget={50000} spent={60000} segments={SEGMENTS} format={yen} label="m" />);
    expect(container.querySelector(".Meter")).toHaveClass("Meter--over");
    const widths = Array.from(container.querySelectorAll<HTMLElement>(".Meter__segment")).map((s) =>
      parseFloat(s.style.width),
    );
    expect(widths.reduce((a, b) => a + b, 0)).toBe(100);
    expect(container.querySelector(".Meter__pct")).toHaveTextContent("120%");
  });

  it("shows a tooltip on focus: name · share · amount", () => {
    render(
      <BudgetMeter budget={100000} spent={60000} segments={SEGMENTS} format={yen} label="m" />,
    );
    act(() => getByRole(container, "button", { name: /^rent/ }).focus());
    expect(document.querySelector(".Meter__tip")).toHaveTextContent("rent33% · ¥ 20,000");
    act(() => (document.activeElement as HTMLElement).blur());
    expect(document.querySelector(".Meter__tip")).toBeNull();
  });
});

describe("budgetMeterSegments", () => {
  const row = (id: string, amount: number, budget?: number): BudgetRow => ({
    id,
    name: id,
    amount,
    share: 0,
    budget,
    over: false,
  });
  const rows = [row("food", 300, 400), row("rent", 200), row("fun", 50, 100), row("gifts", 30)];
  const segmentOf = new Map<string, number | "rest">([
    ["rent", 0],
    ["food", 1],
    ["fun", 2],
    ["gifts", "rest"],
  ]);

  it("against a monthly total, counts every category, in bar order, others grouped", () => {
    expect(budgetMeterSegments(rows, segmentOf, true)).toEqual([
      { id: "rent", label: "rent", amount: 200, slot: 0 },
      { id: "food", label: "food", amount: 300, slot: 1 },
      { id: "fun", label: "fun", amount: 50, slot: 2 },
      { id: "__rest", label: "other categories", amount: 30, slot: "rest" },
    ]);
  });

  it("against category budgets, counts only the budgeted ones", () => {
    expect(budgetMeterSegments(rows, segmentOf, false).map((s) => s.id)).toEqual(["food", "fun"]);
  });

  it("leaves out categories with nothing spent", () => {
    expect(budgetMeterSegments([row("food", 0, 400)], segmentOf, false)).toEqual([]);
  });
});

describe("chart colours", () => {
  it("are the default (Display → Charts: colour); mono is the opt-in", () => {
    expect(DEFAULT_DISPLAY_PREFS.charts).toBe("colour");
  });
});
