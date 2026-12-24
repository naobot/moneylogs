import { describe, expect, it } from "vite-plus/test";

import { layoutCard } from "@/features/share/renderCard";
import { FULL_YEAR } from "./fixture";
import { YEAR_CARDS, yearCardSpec, yearCardsFor } from "../yearCards";

const keepsakes = { face: "(•ω•)", avatar: null, name: "alice", location: null, knickKnack: null };
const percent = { showNames: true, figures: "percent" } as const;

// Any amount the review holds, as the app writes it ("4,120", "18,240.55").
const AMOUNTS = [
  ...FULL_YEAR.totals.map((t) => t.amount),
  ...FULL_YEAR.months,
  ...FULL_YEAR.topCategories.map((c) => c.amount),
  FULL_YEAR.biggestEntry!.amount,
].map((n) => n.toLocaleString("en-US"));

const texts = (spec: ReturnType<typeof yearCardSpec>, format: "story" | "square") =>
  layoutCard(spec, format)
    .flatMap((o) => (o.op === "text" ? [o.text] : []))
    .join("\n");

describe("year cards", () => {
  it("never show an amount, a currency or the biggest spend by default", () => {
    for (const kind of YEAR_CARDS) {
      const spec = yearCardSpec(kind, FULL_YEAR, keepsakes, percent);
      for (const format of ["story", "square"] as const) {
        const drawn = texts(spec, format);
        expect(drawn).not.toMatch(/CAD|JPY/);
        for (const a of AMOUNTS) expect(drawn).not.toContain(a);
        expect(drawn).not.toContain("Osaka");
      }
    }
  });

  it("show amounts on the pie only when asked", () => {
    const spec = yearCardSpec("everything", FULL_YEAR, keepsakes, {
      showNames: true,
      figures: "amounts",
    });
    expect(spec.total).toContain("CAD");
    expect(spec.slices[0].figure).toContain("4,120");
    expect(yearCardSpec("everything", FULL_YEAR, keepsakes, percent).slices[0].figure).toBe("30%");
  });

  it("the everything card: top four and the rest, months, the habit, three small stats", () => {
    const spec = yearCardSpec("everything", FULL_YEAR, keepsakes, percent);
    expect(spec.heading).toBe("my 2026");
    expect(spec.slices.map((s) => s.name)).toEqual([
      "Groceries",
      "Eating out",
      "Transport",
      "Travel",
      "other",
    ]);
    expect(spec.extras?.bars?.on).toBe(6);
    expect(spec.extras?.notes).toEqual(["“coffee” in 142 notes"]);
    expect(spec.extras?.footnote).toBe("298 days logged · 37 no-spend days · busiest on saturdays");
    // Nothing the user asked to leave out.
    const drawn = texts(spec, "story");
    expect(drawn).not.toMatch(/entries|in a row|friend/);
  });

  it("lays out every card in both shapes inside the card", () => {
    for (const kind of YEAR_CARDS) {
      for (const format of ["story", "square"] as const) {
        const ops = layoutCard(yearCardSpec(kind, FULL_YEAR, keepsakes, percent), format);
        const size = format === "story" ? 1920 : 1080;
        for (const o of ops) {
          if ("y" in o && "h" in o) expect(o.y + o.h).toBeLessThanOrEqual(size);
          if (o.op === "text") expect(o.y).toBeLessThan(size);
        }
        expect(ops.length).toBeGreaterThan(10);
      }
    }
  });

  it("offers the cards the year has something for", () => {
    expect(yearCardsFor(FULL_YEAR)).toEqual([...YEAR_CARDS]);
    const quiet = {
      ...FULL_YEAR,
      habits: [],
      topCategories: [],
      knickKnacks: { ...FULL_YEAR.knickKnacks, found: 0, kinds: 0, items: [], rarest: null },
    };
    expect(yearCardsFor(quiet)).not.toContain("everything");
    expect(yearCardsFor(quiet)).not.toContain("habit");
    expect(yearCardsFor(quiet)).not.toContain("shelf");
  });

  it("keep the calendar and its legend above the footer, location and all", () => {
    const grid = (n: number) => Array.from({ length: n }, () => "#".repeat(n));
    const spec = yearCardSpec(
      "days",
      FULL_YEAR,
      { ...keepsakes, avatar: grid(30), location: "Osaka" },
      percent,
    );
    for (const format of ["story", "square"] as const) {
      const ops = layoutCard(spec, format);
      const word = ops.find((o) => o.op === "text" && o.text === "moneylogs");
      if (word?.op !== "text") throw new Error("no wordmark");
      const footerTop = word.y - word.size;
      for (const o of ops) {
        if (o.op === "text" && !o.text.startsWith("moneylogs") && o.y > footerTop * 0.5)
          expect(o.y, `${format}: ${o.text}`).toBeLessThan(footerTop);
        if ((o.op === "rect" || o.op === "frame") && o.y > footerTop * 0.5 && o.h < 100)
          expect(o.y + o.h, format).toBeLessThanOrEqual(footerTop);
      }
    }
  });
});
