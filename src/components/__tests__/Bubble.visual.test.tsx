import { describe, it, expect } from "vite-plus/test";
import { act, useState } from "react";
import Bubble, { BubbleSpeaker, NudgeBadge } from "@/components/Bubble";
import { bubbleClassName } from "@/components/bubbleClassName";
import Button from "@/components/Button";
import Popover from "@/components/Popover";
import { useVisualHarness } from "@/test/visual";

const noop = () => {};
const FACE = "ฅ^•ω•^ฅ";

/** Every bubble from the Bubble board: under the buddy (with actions), beside a face. */
const Bubbles = () => (
  <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
    <div>
      <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 6 }}>
        <span className="keep-case">{FACE}</span>
        <NudgeBadge aria-label="Budget buddy has something" onClick={noop} />
      </div>
      <Bubble className="keep-case" style={{ marginTop: 14 }}>
        november&apos;s all wrapped up! want to look back at it together?
        <div style={{ display: "flex", flexDirection: "column", marginTop: 10 }}>
          <Button text="let's look" variant="primary" size="sm" />
        </div>
      </Bubble>
    </div>
    <BubbleSpeaker face={FACE}>Ooh, an acorn! I&apos;ll keep it safe for a squirrel~</BubbleSpeaker>
    <Bubble inverse className="keep-case" style={{ marginTop: 14 }}>
      I found something while you were out!
    </Bubble>
  </div>
);

/** A bubble floating from a badge, as the nudge does: the tail aims at the anchor. */
const Floating = () => {
  const [anchor, setAnchor] = useState<HTMLSpanElement | null>(null);
  return (
    <div style={{ minHeight: 160, paddingLeft: 40 }}>
      <span ref={setAnchor} style={{ display: "inline-flex" }}>
        <NudgeBadge aria-label="mika sent you something" onClick={noop} expanded />
      </span>
      <Popover
        anchor={anchor}
        open
        placement="bottom"
        align="start"
        className={bubbleClassName({})}
      >
        <span className="keep-case">
          <strong>mika</strong> poked you 3 times
        </span>
      </Popover>
    </div>
  );
};

describe("Bubble (visual)", () => {
  const v = useVisualHarness();

  it("draws each bubble with its tail aimed at the speaker", async () => {
    v.render(<Bubbles />);
    expect(document.querySelectorAll(".Bubble")).toHaveLength(3);
    await v.sizes("bubble");
  });

  it("aims a floating bubble's tail at its anchor", async () => {
    v.render(<Floating />);
    await v.settled();
    const badge = document.querySelector(".NudgeBadge")!.getBoundingClientRect();
    const bubble = document.querySelector(".Popover.Bubble")!;
    // Still a floating layer: Bubble's own styles mustn't pull it back into the page.
    expect(getComputedStyle(bubble).position).toBe("fixed");
    // The tail's tip sits over the badge's centre.
    const tipX =
      bubble.getBoundingClientRect().left +
      parseFloat(getComputedStyle(bubble).getPropertyValue("--popover-arrow-x"));
    expect(Math.abs(tipX - (badge.left + badge.width / 2))).toBeLessThan(1.5);
    await v.snapshot("bubble · floating");
  });

  it("stops the badge bouncing once its bubble is open", () => {
    v.render(<Floating />);
    act(() => {});
    expect(getComputedStyle(document.querySelector(".NudgeBadge")!).animationName).toBe("none");
  });

  it("themes them in night shift", async () => {
    v.night();
    v.render(<Bubbles />);
    await v.snapshot("bubble · night");
  });
});
