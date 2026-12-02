import { afterEach, describe, it, expect } from "vite-plus/test";
import { act } from "react";
import { page } from "vite-plus/test/browser/context";
import { MemoryRouter } from "react-router-dom";
import { DisplaySection } from "../DisplaySection";
import { initDisplayPrefs, setDisplayPrefs } from "@/utils/displayPrefs";
import { initTheme, setTheme } from "@/utils/theme";
import { useVisualHarness } from "@/test/visual";
import "@/pages/me/me.scss";

// /me Display (S6): theme, sizes, format under section labels, the preview below on
// phones and beside on wide screens.
describe("DisplaySection (visual)", () => {
  const v = useVisualHarness();

  afterEach(() => {
    act(() => setTheme("paper"));
  });

  const render = () => {
    initTheme();
    initDisplayPrefs();
    v.render(
      <MemoryRouter>
        <DisplaySection />
      </MemoryRouter>,
    );
  };

  it("renders display at every text and UI size", async () => {
    render();
    expect(v.container.querySelector('[aria-label="text"]')).not.toBeNull();
    expect(v.container.querySelector('[aria-label="UI"]')).not.toBeNull();
    // Paper: no swatches until colour is picked.
    expect(v.container.querySelector(".ThemeSwatches")).toBeNull();
    await v.sizes("display drawer");
  });

  it("phone: colour picked, the swatches in their own inks", async () => {
    await page.viewport(390, 844);
    render();
    act(() => setTheme("riso"));
    await v.settled();
    const active = v.container.querySelector(".ThemeSwatch--active")!;
    expect(active.textContent).toContain("Riso");
    expect(getComputedStyle(active).borderTopWidth).toBe("2px");
    await v.snapshot("display phone · colour");
  });

  it("wide: sizes and format side by side, the preview in its own column", async () => {
    await page.viewport(1440, 900);
    render();
    act(() => setTheme("riso"));
    await v.settled();
    const c = v.container;
    const [sizes, format] = [...c.querySelectorAll(".DisplaySection__pair > section")];
    expect(sizes.getBoundingClientRect().top).toBe(format.getBoundingClientRect().top);
    const preview = c.querySelector(".DisplayPreview")!.getBoundingClientRect();
    const settings = c.querySelector(".DisplaySection__settings")!.getBoundingClientRect();
    expect(preview.left).toBeGreaterThan(settings.right);
    await v.snapshot("display wide");
  });

  it("preview: the entry's note follows entry size and alignment", async () => {
    await page.viewport(390, 844);
    render();
    const note = () => v.container.querySelector(".DisplayPreview__note .wmde-markdown")!;
    const baseSize = parseFloat(getComputedStyle(note()).fontSize);
    act(() => setDisplayPrefs({ entrySize: "xl", entryAlign: "center" }));
    await v.settled();
    expect(getComputedStyle(note()).textAlign).toBe("center");
    expect(parseFloat(getComputedStyle(note()).fontSize) / baseSize).toBeCloseTo(1.3, 2);
    await v.snapshot("display preview · entries xl, centred");
    act(() => setDisplayPrefs({ entrySize: "m", entryAlign: "justify" }));
    await v.snapshot("display preview · entries justified");
  });
});
