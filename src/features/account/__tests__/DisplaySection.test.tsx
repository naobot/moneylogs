import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { DisplaySection } from "@/features/account/DisplaySection";
import { COLOUR_THEMES, getTheme, initTheme } from "@/utils/theme";
import { getDisplayPrefs, initDisplayPrefs } from "@/utils/displayPrefs";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const snowSeason = vi.hoisted(() => ({ now: false }));
vi.mock("@/components/useSnowSeason", () => ({ useSnowSeason: () => snowSeason.now }));

describe("DisplaySection", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    window.localStorage.clear();
    delete document.documentElement.dataset.theme;
    delete document.documentElement.dataset.entrySize;
    delete document.documentElement.dataset.entryAlign;
    delete document.documentElement.dataset.uiSize;
    delete document.documentElement.dataset.textSize;
    initTheme();
    initDisplayPrefs();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() =>
      root.render(
        <MemoryRouter>
          <DisplaySection />
        </MemoryRouter>,
      ),
    );
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    snowSeason.now = false;
  });

  const group = (label: string) =>
    Array.from(container.querySelectorAll<HTMLButtonElement>(`[aria-label="${label}"] button`));
  const selected = (label: string) =>
    group(label).find(
      (b) => b.classList.contains("Button--active") || b.getAttribute("aria-pressed") === "true",
    )?.textContent;
  const swatch = (name: string) => group("Colour").find((b) => b.textContent?.endsWith(name))!;

  it("marks the current theme and switches to night shift", () => {
    expect(selected("Theme")).toBe("paper");

    act(() => group("Theme")[2].click());
    expect(getTheme()).toBe("night");
    expect(document.documentElement.dataset.theme).toBe("night");
    expect(selected("Theme")).toBe("night shift");

    act(() => group("Theme")[0].click());
    expect(getTheme()).toBe("paper");
    expect(selected("Theme")).toBe("paper");
  });

  it("leads each theme option with its icon: sun, star, moon", () => {
    const icons = group("Theme").map((b) => b.querySelector("img")?.getAttribute("src"));
    expect(icons).toEqual([
      expect.stringContaining("sun"),
      expect.stringContaining("star"),
      expect.stringContaining("moon"),
    ]);
  });

  it("shows the swatches once colour is picked, and remembers the last one", () => {
    expect(group("Theme").map((b) => b.textContent)).toEqual(["paper", "colour", "night shift"]);
    expect(container.querySelector(".ThemeSwatches")).toBeNull();

    // Before any colour theme is picked, colour starts at the first one.
    act(() => group("Theme")[1].click());
    expect(getTheme()).toBe("blueprint");
    expect(selected("Theme")).toBe("colour");
    expect(selected("Colour")).toBe("AaBlueprint");

    act(() => swatch("Riso").click());
    expect(getTheme()).toBe("riso");
    expect(document.documentElement.dataset.theme).toBe("riso");
    expect(selected("Colour")).toBe("AaRiso");

    // Away and back: colour remembers Riso.
    act(() => group("Theme")[0].click());
    expect(container.querySelector(".ThemeSwatches")).toBeNull();
    act(() => group("Theme")[1].click());
    expect(getTheme()).toBe("riso");
  });

  it("previews every colour theme in its own inks, grouped by family", () => {
    act(() => group("Theme")[1].click());
    const families = [...container.querySelectorAll(".ThemeSwatches__family-name")];
    expect(families.map((f) => f.textContent)).toEqual(["retro", "pastel", "kasane", "after dark"]);
    const chips = [...container.querySelectorAll<HTMLElement>(".ThemeSwatch__chip")];
    expect(chips.map((c) => c.dataset.theme)).toEqual([...COLOUR_THEMES]);

    act(() => swatch("Gilt").click());
    expect(getTheme()).toBe("gilt");
    expect(swatch("Gilt").getAttribute("aria-pressed")).toBe("true");
  });

  it("labels clock and date options with live examples and switches them", () => {
    expect(group("clock").map((b) => b.textContent)).toEqual(["19:40", "7:40pm"]);
    expect(group("dates").map((b) => b.textContent)).toEqual(["24 Nov", "Nov 24", "11-24"]);
    expect(selected("clock")).toBe("19:40");

    act(() => group("clock")[1].click());
    act(() => group("dates")[2].click());
    expect(getDisplayPrefs()).toMatchObject({ clock: "12h", dateOrder: "iso" });
    expect(selected("clock")).toBe("7:40pm");
    expect(selected("dates")).toBe("11-24");
  });

  it("sets entry size and alignment on the document", () => {
    act(() => group("entries")[3].click());
    act(() => group("entry align")[2].click());
    expect(document.documentElement.dataset.entrySize).toBe("xl");
    expect(document.documentElement.dataset.entryAlign).toBe("justify");
    expect(selected("entries")).toBe("XL");
    expect(selected("entry align")).toBe("justify");
  });

  it("sets the UI size on the document, M by default", () => {
    expect(selected("UI")).toBe("M");
    act(() => group("UI")[2].click());
    expect(document.documentElement.dataset.uiSize).toBe("l");
    expect(getDisplayPrefs().uiSize).toBe("l");
    expect(selected("UI")).toBe("L");
    act(() => group("UI")[0].click());
    expect(document.documentElement.dataset.uiSize).toBe("s");
  });

  it("sets the text size on the document, M by default", () => {
    expect(selected("text")).toBe("M");
    act(() => group("text")[2].click());
    expect(document.documentElement.dataset.textSize).toBe("l");
    expect(getDisplayPrefs().textSize).toBe("l");
    expect(selected("text")).toBe("L");
    act(() => group("text")[1].click());
    expect(document.documentElement.dataset.textSize).toBeUndefined();
  });

  it("turns colour charts off and on with a switch", () => {
    const sw = container.querySelector<HTMLButtonElement>('[role="switch"]')!;
    expect(sw.getAttribute("aria-checked")).toBe("true");
    act(() => sw.click());
    expect(getDisplayPrefs().charts).toBe("mono");
    expect(sw.getAttribute("aria-checked")).toBe("false");
  });

  const switchFor = (label: string) =>
    Array.from(container.querySelectorAll<HTMLElement>('[role="switch"]')).find((sw) =>
      sw.closest("label")?.textContent?.includes(label),
    );
  const rerender = () =>
    act(() =>
      root.render(
        <MemoryRouter>
          <DisplaySection />
        </MemoryRouter>,
      ),
    );

  it("hides the winter snow switch when there's no snow to show", () => {
    expect(switchFor("winter snow")).toBeUndefined();
  });

  it("turns winter snow off and on while it's in season", () => {
    snowSeason.now = true;
    rerender();
    const sw = switchFor("winter snow")!;
    expect(sw.getAttribute("aria-checked")).toBe("true");
    act(() => sw.click());
    expect(getDisplayPrefs().snow).toBe("off");
    expect(sw.getAttribute("aria-checked")).toBe("false");
  });

  it("previews today's bar, an entry and how times read", () => {
    const preview = container.querySelector(".DisplayPreview")!;
    expect(preview.querySelector(".wmde-markdown")).not.toBeNull();
    expect(preview.querySelector(".DisplayPreview__caption")?.textContent).toBe(
      "19:40 · 24 Nov · entries left-aligned",
    );
  });
});
