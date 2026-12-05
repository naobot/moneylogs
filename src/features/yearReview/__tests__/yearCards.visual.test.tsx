import { describe, it, expect } from "vite-plus/test";

import { PRESET_AVATARS } from "@/features/account/avatar/presets";
import { ART } from "@/features/ledger/buddy/knickknacks/art";
import { CardFormat, CardSpec, renderCard, TOKEN_CARD_STYLE } from "@/features/share/renderCard";
import { useVisualHarness } from "@/test/visual";

import { YEAR_CARDS, yearCardSpec } from "../yearCards";
import { FULL_YEAR } from "./fixture";

// The year in review's share cards, story then square.
const keepsakes = {
  face: "ฅ^•ω•^ฅ",
  avatar: PRESET_AVATARS[0].grid,
  name: "Alice",
  location: "Vancouver",
  knickKnack: { grid: ART.snowdrop },
};
const card = (kind: (typeof YEAR_CARDS)[number], figures: "percent" | "amounts" = "percent") =>
  yearCardSpec(kind, FULL_YEAR, keepsakes, { showNames: true, figures });

const showCards = async (
  v: ReturnType<typeof useVisualHarness>,
  cards: ReadonlyArray<[CardSpec, CardFormat]>,
  mono = false,
) => {
  const style = mono ? { ...TOKEN_CARD_STYLE, chart: null } : undefined;
  const urls = await Promise.all(
    cards.map(async ([spec, format]) => URL.createObjectURL(await renderCard(spec, format, style))),
  );
  v.render(
    <div style={{ display: "flex", flexWrap: "wrap", gap: "1rem", alignItems: "flex-start" }}>
      {urls.map((url) => (
        <img key={url} src={url} width={270} alt="" />
      ))}
    </div>,
  );
  await Promise.all(
    Array.from(v.container.querySelectorAll("img")).map((img) =>
      img.complete ? Promise.resolve() : new Promise((resolve) => (img.onload = resolve)),
    ),
  );
  return v.container.querySelectorAll("img");
};

describe("year in review cards (visual)", () => {
  const v = useVisualHarness();

  it("everything: story and square", async () => {
    const imgs = await showCards(v, [
      [card("everything"), "story"],
      [card("everything"), "square"],
      [card("everything", "amounts"), "square"],
    ]);
    expect(imgs[0].naturalHeight).toBe(1920);
    await v.snapshot("year cards everything", { phoneRules: false });
  });

  it("the single cards, story", async () => {
    await showCards(
      v,
      YEAR_CARDS.filter((k) => k !== "everything").map((k) => [card(k), "story"]),
    );
    await v.snapshot("year cards story", { phoneRules: false });
  });

  it("the single cards, square, in mono", async () => {
    await showCards(
      v,
      YEAR_CARDS.filter((k) => k !== "everything").map((k) => [card(k), "square"]),
      true,
    );
    await v.snapshot("year cards square mono", { phoneRules: false });
  });
});
