import { describe, it, expect } from "vite-plus/test";
import Button from "@/components/Button";
import FreshNotice, { FreshCard } from "@/components/FreshNotice";
import { useVisualHarness } from "@/test/visual";

const noop = () => {};

/** The FreshNotice board: alert rows that open their news, and a card with its answers. */
const Notices = () => (
  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
    <FreshNotice onClick={noop}>your budget buddy has something to show you</FreshNotice>
    <FreshNotice onClick={noop}>mika has sent you something!</FreshNotice>
    <FreshCard title="november in review">
      <span>here&apos;s how november went. want to change the budgets for december?</span>
      <div style={{ display: "flex", gap: 8 }}>
        <Button text="adjust budgets" variant="primary" size="sm" />
        <Button text="keep them" variant="secondary" size="sm" />
      </div>
    </FreshCard>
  </div>
);

describe("FreshNotice (visual)", () => {
  const v = useVisualHarness();

  it("draws fresh news with the 4px edge", async () => {
    v.render(<Notices />);
    const row = document.querySelector(".FreshNotice")!;
    expect(getComputedStyle(row).borderLeftWidth).toBe("4px");
    expect(row.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    await v.sizes("fresh notice");
  });

  it("themes it in night shift", async () => {
    v.night();
    v.render(<Notices />);
    await v.snapshot("fresh notice · night");
  });
});
