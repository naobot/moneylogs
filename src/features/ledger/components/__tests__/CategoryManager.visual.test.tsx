import { afterEach, describe, it, expect, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser/context";
// The category window imports the Firebase config, which starts Firebase on import
// and fails without the app's env keys (as in CI). Nothing here talks to a backend.
vi.mock("@/config/firebase-config", () => ({
  auth: {},
  db: {},
  storage: {},
  functions: {},
  analytics: null,
}));
// Its sublog lines look up the viewer's logs: "business" is one of them, linked here.
vi.mock("@/hooks/useGetMyLedgers", () => ({
  useGetMyLedgers: () => ({
    ledgers: [{ id: "biz-log", parentLink: { linkId: "link-biz" } }],
  }),
}));

// The palette's emoji data comes from a CDN: a fixed stand-in, drawn with its classes.
vi.mock("@/components/EmojiPickerPanel", async () => {
  await import("@/components/EmojiPickerPanel.scss");
  const EMOJI = "🍙 🍜 🥬 🍞 🧀 🍎 🥕 ☕ 🚌 🚲 🚕 ✈️ 🏠 🧽 💡 📱".split(" ");
  return {
    default: ({ onSelect }: { onSelect: (emoji: string) => void }) => (
      <div className="EmojiPicker">
        <input className="EmojiPicker__search LineInput" placeholder="search emoji" />
        <div className="EmojiPicker__viewport">
          <div className="EmojiPicker__category">food &amp; drink</div>
          <div className="EmojiPicker__row">
            {EMOJI.map((e) => (
              <button
                key={e}
                type="button"
                className="EmojiPicker__emoji"
                onClick={() => onSelect(e)}
              >
                {e}
              </button>
            ))}
          </div>
        </div>
      </div>
    ),
  };
});

import CategoryManager from "../CategoryManager";
import { ToastProvider } from "@/contexts/ToastContext";
import { LedgerCategory } from "@/types/ledger";
import { MemoryRouter } from "react-router-dom";
import { act } from "react";
import { useVisualHarness } from "@/test/visual";
import "../Ledger.scss";

const CATEGORIES: LedgerCategory[] = [
  { id: "food", name: "food", order: 0, budget: { JPY: 30000 } },
  { id: "transport", name: "transport", order: 1 },
  { id: "home", name: "home", order: 2 },
  { id: "old", name: "old stuff", order: 3, archived: true },
];

const PHONE = { width: 390, height: 844 };
// The browser's size in the visual project unless a test changes it.
const DEFAULT = { width: 414, height: 896 };

// The categories window on a phone, with the "Make it a sublog" line under the add form
// (only offered on logs that can have sublogs).
describe("CategoryManager (visual)", () => {
  const v = useVisualHarness();

  afterEach(async () => {
    await page.viewport(DEFAULT.width, DEFAULT.height);
  });

  it("renders the category list with the sublog entry point", async () => {
    await page.viewport(PHONE.width, PHONE.height);
    v.render(
      <ToastProvider>
        <CategoryManager
          isOpen
          categories={CATEGORIES}
          defaultCurrency="JPY"
          onClose={() => {}}
          onSave={async () => {}}
          checkInUse={async () => false}
          onSublogHelp={() => {}}
        />
      </ToastProvider>,
    );

    expect(document.body.textContent).toContain("Make it a sublog");
    await v.sizes("categories window with sublog line");
  });

  it("opens a sublog line on what it is and the way into its log", async () => {
    await page.viewport(PHONE.width, PHONE.height);
    const withSublog: LedgerCategory[] = [
      ...CATEGORIES,
      { id: "biz", name: "business", order: 4, sublog: { linkId: "link-biz" } },
    ];
    v.render(
      <MemoryRouter>
        <ToastProvider>
          <CategoryManager
            isOpen
            categories={withSublog}
            defaultCurrency="JPY"
            onClose={() => {}}
            onSave={async () => {}}
            checkInUse={async () => false}
          />
        </ToastProvider>
      </MemoryRouter>,
    );
    const row = [...document.querySelectorAll<HTMLElement>("#modal-root button")].find((b) =>
      b.textContent?.includes("business"),
    )!;
    act(() => row.click());
    const open = document.querySelector<HTMLAnchorElement>(
      'a[aria-label="Open the business log"]',
    )!;
    expect(open.getAttribute("href")).toBe("/l/biz-log");
    // Right under the name, before its settings.
    const labels = [...document.querySelectorAll(".CategoryDetail .SectionLabel__name")].map(
      (h) => h.textContent,
    );
    expect(labels[0]).toBe("sublog");
    await v.sizes("categories window · sublog line");
  });

  it("puts the emoji choice left of the name, opening the reactions' palette", async () => {
    await page.viewport(PHONE.width, PHONE.height);
    const withEmoji = CATEGORIES.map((c) => (c.id === "food" ? { ...c, emoji: "🍙" } : c));
    const render = (categories: LedgerCategory[]) =>
      v.render(
        <MemoryRouter>
          <ToastProvider>
            <CategoryManager
              isOpen
              categories={categories}
              defaultCurrency="JPY"
              onClose={() => {}}
              onSave={async () => {}}
              checkInUse={async () => false}
            />
          </ToastProvider>
        </MemoryRouter>,
      );
    const openRow = (name: string) => {
      const row = [...document.querySelectorAll<HTMLElement>(".CategoryManager__select")].find(
        (b) => b.querySelector(".CategoryManager__nameText")?.textContent === name,
      )!;
      act(() => row.click());
    };

    render(withEmoji);
    // The list shows it before the name.
    expect(document.querySelector(".CategoryManager__emoji")!.textContent).toBe("🍙");
    openRow("transport");
    // None yet: the smiley, on the line of the name's box.
    const choice = document.querySelector<HTMLElement>(".EmojiChoice")!;
    const box = document.querySelector(".CategoryDetail__nameField .Field__box")!;
    expect(choice.querySelector(".Icon, svg, img")).not.toBeNull();
    expect(choice.getBoundingClientRect().right).toBeLessThan(box.getBoundingClientRect().left);
    expect(
      Math.abs(choice.getBoundingClientRect().bottom - box.getBoundingClientRect().bottom),
    ).toBeLessThan(1);
    await v.sizes("categories window · emoji none");

    act(() =>
      document.querySelector<HTMLButtonElement>('[aria-label="Back to categories"]')!.click(),
    );
    openRow("food");
    act(() => document.querySelector<HTMLButtonElement>(".EmojiChoice")!.click());
    await v.settled();
    const panel = document.querySelector<HTMLElement>(".EmojiChoice__panel")!;
    expect(panel.textContent).toContain("remove");
    expect(panel.getBoundingClientRect().right).toBeLessThanOrEqual(PHONE.width);
    await v.sizes("categories window · emoji palette");
  });
});
