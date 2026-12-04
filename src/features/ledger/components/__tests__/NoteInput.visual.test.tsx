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
import { useVisualHarness } from "@/test/visual";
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
});
