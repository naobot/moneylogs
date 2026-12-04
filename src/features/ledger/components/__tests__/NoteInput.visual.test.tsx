import { describe, it, expect, vi } from "vite-plus/test";
import { act } from "react";

// EntryForm's imports reach the Firebase config, which starts Auth on import: CI has no
// .env (no API key), so it's mocked here as in the other ledger scenes.
vi.mock("@/config/firebase-config", () => ({
  auth: {},
  db: {},
  storage: {},
  functions: {},
  analytics: null,
}));
import EntryForm from "@/features/ledger/components/EntryForm";
import { LedgerCategory } from "@/types/ledger";
import { PHONE, useVisualHarness } from "@/test/visual";
// The form's layout lives with the rest of the ledger's.
import "@/features/ledger/components/Ledger.scss";

const CATEGORIES: LedgerCategory[] = [
  { id: "food", name: "Food", order: 0 },
  { id: "treats", name: "Treats", order: 1 },
];

const SUGGESTIONS = {
  coffee: { note: "Coffee", categoryId: "treats", count: 12, lastDate: "2026-12-02" },
  "coffee beans": { note: "Coffee beans", categoryId: "food", count: 3, lastDate: "2026-11-20" },
  "iced coffee with oat milk at the station kiosk": {
    note: "Iced coffee with oat milk at the station kiosk",
    categoryId: "treats",
    count: 1,
    lastDate: "2026-08-14",
  },
};

/** The add form's note with your past notes listed under it, one highlighted. */
describe("note autocomplete (visual)", () => {
  const v = useVisualHarness();

  it("lists past notes under the note field", async () => {
    v.render(
      <div style={{ minHeight: 520 }}>
        <EntryForm
          mode="add"
          categories={CATEGORIES}
          initial={{
            kind: "spend",
            amount: "",
            currency: "CAD",
            categoryId: "food",
            date: "2026-12-04",
            note: "",
          }}
          isSaving={false}
          onSubmit={async () => {}}
          noteSuggestions={SUGGESTIONS}
        />
      </div>,
    );
    const bar = v.container.querySelector<HTMLButtonElement>(".EntryForm__bar");
    if (bar) act(() => bar.click());
    const note = v.container.querySelector<HTMLInputElement>(".NoteInput input")!;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      note.focus();
      setValue.call(note, "cof");
      note.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => {
      note.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    });
    await v.settled();
    expect(document.querySelectorAll(".NoteInput__option")).toHaveLength(3);
    await v.sizes("note autocomplete · list open");
  });

  // Devin review on #373: in a list that scrolls, the row you arrow to stays in view, and
  // a long category name never squeezes out the note.
  it("keeps the arrowed-to row in view, and long categories cut short", async () => {
    await v.viewport({ width: PHONE.width, height: 420 });
    const categories: LedgerCategory[] = [
      ...CATEGORIES,
      { id: "long", name: "weekend trips with the whole extended family", order: 2 },
    ];
    const many = Object.fromEntries(
      ["Cafe", "Cake", "Candles", "Canal boat", "Candy", "Cat food"].map((note, i) => [
        note.toLowerCase(),
        {
          note,
          categoryId: i === 0 ? "long" : "food",
          count: 10 - i,
          lastDate: "2026-12-01",
        },
      ]),
    );
    v.render(
      // As tall as the screen, so the shot takes in the list floating under the field.
      <div style={{ minHeight: 400 }}>
        <EntryForm
          mode="add"
          categories={categories}
          initial={{
            kind: "spend",
            amount: "",
            currency: "CAD",
            categoryId: "food",
            date: "2026-12-04",
            note: "",
          }}
          isSaving={false}
          onSubmit={async () => {}}
          noteSuggestions={many}
        />
      </div>,
    );
    const bar = v.container.querySelector<HTMLButtonElement>(".EntryForm__bar");
    if (bar) act(() => bar.click());
    const note = v.container.querySelector<HTMLInputElement>(".NoteInput input")!;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      note.focus();
      setValue.call(note, "ca");
      note.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await v.settled();
    const list = document.querySelector<HTMLElement>(".NoteInput__list")!;
    const options = Array.from(document.querySelectorAll<HTMLElement>(".NoteInput__option"));
    expect(options).toHaveLength(6);
    // Room for only some of them: the list scrolls.
    expect(list.scrollHeight).toBeGreaterThan(list.clientHeight);

    // Arrow up wraps to the last row, out of view until it's scrolled to.
    act(() => {
      note.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    });
    await v.settled();
    const last = options[5].getBoundingClientRect();
    const box = list.getBoundingClientRect();
    expect(options[5].classList).toContain("SelectList__option--active");
    expect(last.top).toBeGreaterThanOrEqual(box.top - 1);
    expect(last.bottom).toBeLessThanOrEqual(box.bottom + 1);

    // The long category takes at most half the row; the note keeps the rest.
    const first = options[0];
    const category = first.querySelector<HTMLElement>(".NoteInput__category")!;
    const noteText = first.querySelector<HTMLElement>(".NoteInput__note")!;
    expect(category.getBoundingClientRect().width).toBeLessThanOrEqual(
      first.getBoundingClientRect().width / 2 + 1,
    );
    expect(noteText.getBoundingClientRect().width).toBeGreaterThan(0);
    expect(noteText.textContent).toBe("Cafe");
    // A snapshot, not sizes(): sizes() shoots at a full phone height, where nothing scrolls.
    await v.snapshot("note autocomplete · scrolled to the last row");
  });

  // Devin review on #373: when the arrow keys scroll the list, a row slides under a mouse
  // resting on it. That isn't the pointer moving, so the arrowed-to row stays ringed, and
  // Enter takes it.
  it("a still mouse doesn't take over the row you arrowed to", async () => {
    await v.viewport({ width: PHONE.width, height: 420 });
    const many = Object.fromEntries(
      ["Cafe", "Cake", "Candles", "Canal boat", "Candy", "Cat food"].map((note, i) => [
        note.toLowerCase(),
        { note, categoryId: "food", count: 10 - i, lastDate: "2026-12-01" },
      ]),
    );
    v.render(
      <div style={{ minHeight: 400 }}>
        <EntryForm
          mode="add"
          categories={CATEGORIES}
          initial={{
            kind: "spend",
            amount: "",
            currency: "CAD",
            categoryId: "food",
            date: "2026-12-04",
            note: "",
          }}
          isSaving={false}
          onSubmit={async () => {}}
          noteSuggestions={many}
        />
      </div>,
    );
    const bar = v.container.querySelector<HTMLButtonElement>(".EntryForm__bar");
    if (bar) act(() => bar.click());
    const note = v.container.querySelector<HTMLInputElement>(".NoteInput input")!;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      note.focus();
      setValue.call(note, "ca");
      note.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await v.settled();
    const options = Array.from(document.querySelectorAll<HTMLElement>(".NoteInput__option"));
    const key = (k: string) =>
      act(() => {
        note.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
      });
    const pointer = (type: string, x: number, y: number) => {
      const target = document.elementFromPoint(x, y)!;
      act(() => {
        target.dispatchEvent(
          new PointerEvent(type, { clientX: x, clientY: y, bubbles: type !== "pointerenter" }),
        );
      });
    };

    // What a browser sends as the pointer crosses into a row.
    const arrive = (x: number, y: number) => {
      pointer("pointerover", x, y);
      pointer("pointerenter", x, y);
      pointer("pointermove", x, y);
    };

    // The mouse moves onto the first row and rests there: hover rings it.
    const r = options[0].getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    arrive(x, y);
    expect(options[0].classList).toContain("SelectList__option--active");

    // Up twice: past "just what's typed" to the last row, which scrolls the list.
    key("ArrowUp");
    key("ArrowUp");
    await v.settled();
    expect(options[5].classList).toContain("SelectList__option--active");
    // Another row now sits under the still mouse; the browser says it was entered, and
    // may report a move at the same spot.
    const under = document.elementFromPoint(x, y)!.closest(".NoteInput__option");
    expect(under).not.toBe(options[5]);
    arrive(x, y);
    expect(options[5].classList).toContain("SelectList__option--active");

    // Moving the mouse does take it over.
    arrive(x, y + 2);
    expect(under?.classList).toContain("SelectList__option--active");

    key("ArrowDown");
    key("ArrowUp");
    key("Enter");
    await v.settled();
    expect(note.value).toBe(under?.querySelector(".NoteInput__note")?.textContent);
  });
});
