import { describe, it, expect } from "vite-plus/test";
import { act } from "react";
import BudgetMeter, { MeterSegment } from "@/components/Meter";
import { useVisualHarness } from "@/test/visual";

const yen = (n: number) => `¥ ${n.toLocaleString("en")}`;
const SEGMENTS: MeterSegment[] = [
  { id: "food", label: "food", amount: 26400, slot: 0 },
  { id: "rent", label: "rent", amount: 16900, slot: 1 },
  { id: "transport", label: "transport", amount: 12700, slot: 2 },
  { id: "fun", label: "eating out with friends after work", amount: 8400, slot: 3 },
  { id: "__rest", label: "other categories", amount: 3600, slot: "rest" },
];
const SPENT = SEGMENTS.reduce((sum, s) => sum + s.amount, 0);

/** Under budget, close to it, and over it. */
const Meters = () => (
  <div style={{ display: "flex", flexDirection: "column", gap: 24, paddingTop: 36 }}>
    <BudgetMeter
      budget={94000}
      spent={SPENT}
      segments={SEGMENTS}
      format={yen}
      label="JPY budget used"
    />
    <BudgetMeter
      budget={70000}
      spent={SPENT}
      segments={SEGMENTS}
      format={yen}
      label="JPY budget used"
    />
    <BudgetMeter
      budget={54000}
      spent={SPENT}
      segments={SEGMENTS}
      format={yen}
      label="JPY budget used"
    />
  </div>
);

describe("Meter (visual)", () => {
  const v = useVisualHarness();

  it("splits the budget meter into category segments in the chart colours", async () => {
    v.render(<Meters />);
    expect(document.querySelectorAll(".Meter--over")).toHaveLength(1);
    await v.sizes("budget meter");
  });

  it("names a segment in a tooltip on hover or focus", async () => {
    v.render(<Meters />);
    act(() => document.querySelectorAll<HTMLElement>(".Meter__segment")[3].focus());
    expect(document.querySelector(".Meter__tip")).toHaveTextContent(
      "eating out with friends after work12% · ¥ 8,400",
    );
    await v.snapshot("budget meter · tooltip");
  });

  it("uses the 1-bit ramp under Display → Charts: mono", async () => {
    document.documentElement.dataset.charts = "mono";
    try {
      v.render(<Meters />);
      await v.snapshot("budget meter · mono");
    } finally {
      delete document.documentElement.dataset.charts;
    }
  });

  it("themes it in night shift", async () => {
    v.night();
    v.render(<Meters />);
    await v.snapshot("budget meter · night");
  });
});
