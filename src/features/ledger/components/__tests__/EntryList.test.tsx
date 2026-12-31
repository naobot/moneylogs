import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import EntryList from "@/features/ledger/components/EntryList";
import { LedgerCategory, LedgerEntry } from "@/types/ledger";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CATEGORIES: LedgerCategory[] = [{ id: "food", name: "Food", order: 0 }];
const ENTRIES = [
  {
    id: "e1",
    amount: 1200,
    currency: "JPY",
    categoryId: "food",
    date: "2026-11-03",
    month: "2026-11",
    note: "lunch",
    authorUid: "u1",
    authorName: "Me",
  },
] as unknown as LedgerEntry[];

describe("EntryList editing", () => {
  let container: HTMLDivElement;
  let root: Root;
  let scrollIntoView: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView as unknown as Element["scrollIntoView"];
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() =>
      root.render(
        <EntryList
          entries={ENTRIES}
          categories={CATEGORIES}
          currentUid="u1"
          today="2026-11-03"
          showAuthors={false}
          isSavingEdit={false}
          isDeleting={false}
          onEdit={async () => {}}
          onDelete={async () => {}}
        />,
      ),
    );
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const scrim = () => container.querySelector(".EntryList__scrim") as HTMLElement | null;
  const startEditing = () =>
    act(() => (container.querySelector('[aria-label="Edit Food"]') as HTMLButtonElement).click());

  it("dims the screen and scrolls the entry to the top while editing", () => {
    expect(scrim()).toBeNull();
    startEditing();
    const row = container.querySelector(".EntryList__row--editing");
    expect(row).not.toBeNull();
    expect(scrim()).not.toBeNull();
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView.mock.contexts[0]).toBe(row);
    expect(scrollIntoView.mock.calls[0][0]).toMatchObject({ block: "start" });
  });

  it("cancels the edit when the dimmed area is clicked", () => {
    startEditing();
    act(() => scrim()!.click());
    expect(container.querySelector(".EntryList__row--editing")).toBeNull();
    expect(scrim()).toBeNull();
  });

  const more = () => container.querySelector(".EntryList__more") as HTMLButtonElement;
  const menuItem = (label: string) =>
    [...document.querySelectorAll('[role="menuitem"]')].find(
      (b) => b.textContent?.trim() === label,
    ) as HTMLButtonElement | undefined;

  it("heads today with the black bar and its total", () => {
    const header = container.querySelector(".EntryList__day .SectionLabel")!;
    expect(header.classList.contains("SectionLabel--today")).toBe(true);
    expect(header.textContent).toMatch(/^today · Tue 3 Nov/);
  });

  it("names each row's actions after its category", () => {
    expect(more().getAttribute("aria-label")).toBe("Actions for Food");
    expect(container.querySelector('[aria-label="Delete Food"]')).not.toBeNull();
  });

  it("opens the phone's ⋯ menu with edit and delete", () => {
    expect(more().getAttribute("aria-expanded")).toBe("false");
    act(() => more().click());
    expect(more().getAttribute("aria-expanded")).toBe("true");
    expect(menuItem("edit")).toBeDefined();
    expect(menuItem("delete")).toBeDefined();
  });

  it("starts editing from the menu and closes it", () => {
    act(() => more().click());
    act(() => menuItem("edit")!.click());
    expect(container.querySelector(".EntryList__row--editing")).not.toBeNull();
    expect(menuItem("edit")).toBeUndefined();
  });

  it("asks before deleting from the menu", () => {
    act(() => more().click());
    act(() => menuItem("delete")!.click());
    expect(document.body.textContent).toContain("cancel");
  });
});

describe("EntryList day headers", () => {
  it("uses section labels for earlier days, so the black bar is today's alone", () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    act(() =>
      root.render(
        <EntryList
          entries={ENTRIES}
          categories={CATEGORIES}
          today="2026-11-04"
          showAuthors={false}
          isSavingEdit={false}
          isDeleting={false}
          onEdit={async () => {}}
          onDelete={async () => {}}
        />,
      ),
    );
    const header = container.querySelector(".EntryList__day .SectionLabel")!;
    expect(header.classList.contains("SectionLabel--today")).toBe(false);
    expect(header.textContent).toMatch(/^Tue 3 Nov/);
    // Someone else's entry: no actions.
    expect(container.querySelector(".EntryList__actions")!.childElementCount).toBe(0);
    act(() => root.unmount());
  });

  it("gives each noted day a place before anything's logged there, at 0", () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    const list = (today: string) => (
      <EntryList
        entries={ENTRIES}
        categories={CATEGORIES}
        today={today}
        dayNotes={{
          notes: new Map([
            [
              today,
              <p key="today" className="note">
                nothing spent today
              </p>,
            ],
            [
              "2026-11-01",
              <p key="sun" className="note">
                nothing spent on sun 1
              </p>,
            ],
          ]),
          currency: "JPY",
        }}
        showAuthors={false}
        isSavingEdit={false}
        isDeleting={false}
        onEdit={async () => {}}
        onDelete={async () => {}}
      />
    );
    act(() => root.render(list("2026-11-04")));
    const days = [...container.querySelectorAll(".EntryList__day")];
    expect(days.map((d) => d.querySelector(".SectionLabel")!.textContent)).toEqual([
      "today · Wed 4 Nov0 JPY",
      "Tue 3 Nov1,200 JPY",
      "Sun 1 Nov0 JPY",
    ]);
    expect(days[0]!.querySelector(".EntryList__dayNote .note")).not.toBeNull();
    expect(days[2]!.querySelector(".EntryList__dayNote")!.textContent).toBe(
      "nothing spent on sun 1",
    );
    // Today with entries: the note sits under its header, above the rows.
    act(() => root.render(list("2026-11-03")));
    const today = container.querySelector(".EntryList__day")!;
    expect(container.querySelectorAll(".EntryList__day")).toHaveLength(2);
    expect(today.children[1]!.className).toBe("EntryList__dayNote");
    act(() => root.unmount());
  });
});

describe("EntryList reordering", () => {
  const DAY = [
    ...ENTRIES,
    {
      id: "e2",
      amount: 230,
      currency: "JPY",
      categoryId: "food",
      date: "2026-11-03",
      month: "2026-11",
      note: "snack",
      authorUid: "u2",
      authorName: "Sam",
    },
  ] as unknown as LedgerEntry[];

  let container: HTMLDivElement;
  let root: Root;
  const render = (entries: LedgerEntry[], onMove?: () => Promise<unknown>) =>
    act(() =>
      root.render(
        <EntryList
          entries={entries}
          categories={CATEGORIES}
          currentUid="u1"
          today="2026-11-03"
          showAuthors
          isSavingEdit={false}
          isDeleting={false}
          onEdit={async () => {}}
          onDelete={async () => {}}
          onMove={onMove}
        />,
      ),
    );

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const handles = () => [...container.querySelectorAll(".EntryList__handle")];
  const menuItem = (label: string) =>
    [...document.querySelectorAll('[role="menuitem"]')].find((b) =>
      b.textContent?.trim().endsWith(label),
    ) as HTMLButtonElement | undefined;
  const openMenu = () =>
    act(() => (container.querySelector(".EntryList__more") as HTMLButtonElement).click());
  const day = () => container.querySelector(".EntryList__day")!;

  it("gives only your own entries a handle, while everyone's rows make way", () => {
    render(DAY, async () => {});
    expect(container.querySelectorAll(".EntryList__row--sortable")).toHaveLength(2);
    expect(handles()).toHaveLength(1);
    expect(handles()[0]!.getAttribute("aria-label")).toBe("Move Food, lunch");
  });

  it("puts the category's emoji before its name, and marks the rows you can drag", () => {
    act(() =>
      root.render(
        <EntryList
          entries={DAY}
          categories={[{ ...CATEGORIES[0]!, emoji: "🍙" }]}
          currentUid="u1"
          today="2026-11-03"
          showAuthors
          isSavingEdit={false}
          isDeleting={false}
          onEdit={async () => {}}
          onDelete={async () => {}}
          onMove={async () => {}}
        />,
      ),
    );
    const names = [...container.querySelectorAll(".EntryList__category")].map(
      (el) => el.textContent,
    );
    expect(names).toEqual(["🍙Food", "🍙Food"]);
    expect(container.querySelector(".EntryList__emoji")?.getAttribute("aria-hidden")).toBe("true");
    expect(container.querySelectorAll(".EntryList__row--draggable")).toHaveLength(1);
  });

  it("puts a phone's day in reorder mode from ⋯, until done", () => {
    render(DAY, async () => {});
    expect(day().classList.contains("EntryList__day--reordering")).toBe(false);
    openMenu();
    act(() => menuItem("reorder")!.click());
    expect(day().classList.contains("EntryList__day--reordering")).toBe(true);
    const done = day().querySelector(".SectionLabel__action") as HTMLButtonElement;
    expect(done.textContent).toBe("done");
    act(() => done.click());
    expect(day().classList.contains("EntryList__day--reordering")).toBe(false);
    expect(day().querySelector(".SectionLabel__action")).toBeNull();
  });

  it("offers no reordering where there's nothing to move past", () => {
    render(ENTRIES, async () => {});
    expect(handles()).toHaveLength(0);
    openMenu();
    expect(menuItem("edit")).toBeDefined();
    expect(menuItem("reorder")).toBeUndefined();
  });

  it("offers no reordering without onMove (search results, previews)", () => {
    render(DAY);
    expect(handles()).toHaveLength(0);
    expect(container.querySelector(".EntryList__row--sortable")).toBeNull();
    openMenu();
    expect(menuItem("reorder")).toBeUndefined();
  });
});

describe("EntryList payments", () => {
  const PAYMENT = {
    id: "pay1",
    kind: "payment",
    categoryId: "__payments",
    from: "u2",
    to: "u1",
    amount: 3000,
    currency: "JPY",
    date: "2026-11-04",
    month: "2026-11",
    authorUid: "u2",
    authorName: "Kai",
  } as unknown as LedgerEntry;
  const splitting = {
    log: { split: { on: true, since: "2026-11-01" }, memberUids: ["u1", "u2"] },
    participants: [],
    you: "u1",
    nameOf: (id: string) => (id === "u1" ? "you" : "Kai"),
  };
  let container: HTMLDivElement;
  let root: Root;

  const show = (showPayments: boolean) =>
    act(() =>
      root.render(
        <EntryList
          entries={[PAYMENT, ...ENTRIES]}
          categories={CATEGORIES}
          currentUid="u1"
          showAuthors={false}
          isSavingEdit={false}
          isDeleting={false}
          onEdit={async () => {}}
          onDelete={async () => {}}
          splitting={splitting}
          showPayments={showPayments}
        />,
      ),
    );

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("reads who paid whom", () => {
    show(true);
    expect(container.textContent).toContain("Kai paid you");
    expect(container.textContent).not.toContain("payment hidden");
  });

  it("keeps a day of only hidden payments, saying so", () => {
    show(false);
    expect(container.textContent).not.toContain("Kai paid you");
    const days = container.querySelectorAll(".EntryList__day");
    expect(days).toHaveLength(2);
    expect(days[0].textContent).toContain("1 payment hidden");
    // Between two members it doesn't move the total, so it doesn't say it does.
    expect(days[0].textContent).not.toContain("counted in the total");
  });

  it("leaves a hidden loan out of the day's total: payments are never spending", () => {
    act(() =>
      root.render(
        <EntryList
          entries={[{ ...PAYMENT, from: "u1", to: "p-mum0000001", authorUid: "u1" }, ...ENTRIES]}
          categories={CATEGORIES}
          currentUid="u1"
          showAuthors={false}
          isSavingEdit={false}
          isDeleting={false}
          onEdit={async () => {}}
          onDelete={async () => {}}
          splitting={splitting}
          showPayments={false}
        />,
      ),
    );
    const day = container.querySelector(".EntryList__day")?.textContent ?? "";
    expect(day).toContain("1 payment hidden");
    expect(day).not.toContain("counted in the total");
  });
});

describe("EntryList badges", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("puts a one-off, scheduled or fixed entry's icon right after its note", () => {
    const entry = (id: string, extra: Partial<LedgerEntry>) =>
      ({ ...ENTRIES[0], id, ...extra }) as LedgerEntry;
    act(() =>
      root.render(
        <EntryList
          entries={[
            entry("plain", {}),
            entry("laptop", { note: "laptop", oneOff: true }),
            entry("rent", { note: "rent", categoryId: "housing", scheduleId: "s1" }),
            entry("water", { note: "water", categoryId: "housing" }),
          ]}
          categories={[...CATEGORIES, { id: "housing", name: "Housing", order: 1 }]}
          currentUid="u1"
          today="2026-11-03"
          showAuthors
          isSavingEdit={false}
          isDeleting={false}
          onEdit={async () => {}}
          onDelete={async () => {}}
        />,
      ),
    );
    const note = (text: string) =>
      [...container.querySelectorAll(".EntryList__note")].find((n) =>
        n.textContent?.startsWith(text),
      )!;
    const badges = (text: string) =>
      [...note(text).querySelectorAll(".EntryBadge")].map((b) => b.getAttribute("aria-label"));
    expect(badges("lunch")).toEqual([]);
    expect(badges("laptop")).toEqual(["one-off"]);
    expect(badges("rent")).toEqual(["scheduled"]);
    expect(badges("water")).toEqual(["fixed cost"]);
    // Inline, before the author.
    expect(note("laptop").textContent).toBe("laptop 1× · Me");
  });
});
