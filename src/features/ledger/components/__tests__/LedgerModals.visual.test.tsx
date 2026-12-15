import { afterEach, describe, it, expect, vi } from "vite-plus/test";
import { act } from "react";
import { page } from "vite-plus/test/browser/context";

// The financial log's modals (S8): category detail, the budget helper, import.
vi.mock("@/config/firebase-config", () => ({
  auth: {},
  db: {},
  storage: {},
  functions: {},
  analytics: null,
}));
vi.mock("@/hooks/useGetMyLedgers", () => ({ useGetMyLedgers: () => ({ ledgers: [] }) }));
// Loans and paybacks name the log's people (useEntrySplitting).
vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({ user: { id: "doc-1", userId: "uid-1" } }),
}));
vi.mock("@/hooks/useProfiles", () => ({
  useProfiles: () => ({ profiles: new Map(), isLoading: false }),
  profileName: (_: unknown, id: string) => ({ "doc-1": "Alice", "doc-2": "Bo" })[id],
}));
vi.mock("firebase/functions", () => ({
  httpsCallable: (_functions: unknown, name: string) =>
    name === "checkLedgerImport"
      ? async () => ({
          data: {
            alreadyImported: [],
            possibleDuplicates: { "mf:a3": { entryId: "e9", note: "7-11", authorName: "Mina" } },
            moneyIn: true,
          },
        })
      : async () => ({ data: {} }),
}));

import CategoryManager from "../CategoryManager";
import ImportModal from "@/features/ledger/import/ImportModal";
import { ToastProvider } from "@/contexts/ToastContext";
import { Ledger, LedgerCategory } from "@/types/ledger";
import { useVisualHarness } from "@/test/visual";
import { budgetChangeNote } from "@/utils/budgetHistory";
import { CURRENCIES } from "@/utils/currency";
import "../Ledger.scss";

const CATEGORIES: LedgerCategory[] = [
  { id: "food", name: "groceries", order: 0, budget: { JPY: 25000 } },
  { id: "eating_out", name: "dining out", order: 1, budget: { JPY: 12000 } },
  { id: "housing", name: "rent", order: 2, fixed: true },
  { id: "transport", name: "transit", order: 3 },
];

const LEDGER = {
  id: "L1",
  title: "household",
  defaultCurrency: "JPY",
  memberUids: ["uid-1"],
  categories: [
    { id: "food", name: "食費", order: 0 },
    { id: "fun", name: "Fun", order: 1 },
  ],
} as unknown as Ledger;

const MF = [
  "計算対象,日付,内容,金額（円）,保有金融機関,大項目,中項目,メモ,振替,ID",
  "1,2024/11/03,ローソン,-1280,カード,食費,食料品,,0,a1",
  "1,2024/11/04,映画,-1800,カード,趣味・娯楽,映画,,0,a2",
  "1,2024/12/01,セブン,-500,カード,食費,外食,,0,a3",
].join("\n");

const PHONE = { width: 390, height: 844 };
const click = (el: Element | null | undefined) => act(() => (el as HTMLElement).click());
const button = (text: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (b) => b.textContent?.trim() === text,
  );

describe("ledger modals (visual)", () => {
  const v = useVisualHarness();

  afterEach(async () => {
    await page.viewport(414, 896);
  });

  it("categories: one category's detail, with the fixed-cost switch", async () => {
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
        />
      </ToastProvider>,
    );
    click(
      [...document.querySelectorAll(".CategoryManager__select")].find((b) =>
        b.textContent?.includes("groceries"),
      ),
    );
    await v.settled();
    expect(document.querySelector('.CategoryDetail [role="switch"]')).not.toBeNull();
    expect(document.querySelector(".CategoryDetail .Button--danger")?.textContent).toBe("delete…");
    await v.snapshot("category detail phone");
  });

  it("budget helper: numbered steps and the saving choices as radio rows", async () => {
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
        />
      </ToastProvider>,
    );
    click(button("Help me set a budget"));
    click(button("Start"));
    const type = (label: string, value: string) => {
      const input = document.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      act(() => {
        set.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    type("Monthly income", "300000");
    click(button("Next"));
    type("Rent or mortgage", "90000");
    click(button("Next"));
    click(
      [...document.querySelectorAll(".RadioRows__row")].find((r) =>
        r.textContent?.includes("save steadily"),
      ),
    );
    await v.settled();
    expect(document.querySelector(".Modal__title")?.textContent).toBe("set a budget · step 4 of 5");
    expect(document.querySelector('.Steps [aria-current="step"]')?.textContent).toContain("saving");
    await v.snapshot("budget helper saving phone");
  });

  it("categories from last month's stats: the note, the total, and what last month spent per budget", async () => {
    v.render(
      <ToastProvider>
        <CategoryManager
          isOpen
          categories={CATEGORIES}
          defaultCurrency="JPY"
          onClose={() => {}}
          onSave={async () => {}}
          checkInUse={async () => false}
          totals={{ JPY: 78000 }}
          note={budgetChangeNote("2026-11", "2026-12")}
          lastMonth={{
            month: "2026-11",
            summary: {
              totals: { JPY: 81200 },
              byCategory: Object.fromEntries(
                CATEGORIES.filter((c) => !c.archived)
                  .slice(0, 2)
                  .map((c, i) => [c.id, { JPY: [42300, 6800][i] }]),
              ),
            },
          }}
        />
      </ToastProvider>,
    );
    await v.settled();
    expect(document.querySelector(".BudgetNote")?.textContent).toBe(
      "Changes apply from December on. November keeps its own budgets.",
    );
    expect(document.querySelector(".BudgetTotal")?.textContent).toContain(
      "Spent in November: 81,200 JPY.",
    );
    await v.sizes("categories with budgets from last month");
  });

  // Wide layout opens the first category beside the list, inverted; its spending
  // reference must take the inverse ink rather than the muted ink (same as the ground).
  // The monthly total runs across both panes, its notes over the detail.
  it("categories wide: the selected row's last-month spending stays legible", async () => {
    await page.viewport(1100, 800);
    v.render(
      <ToastProvider>
        <CategoryManager
          isOpen
          categories={CATEGORIES}
          defaultCurrency="JPY"
          onClose={() => {}}
          onSave={async () => {}}
          checkInUse={async () => false}
          totals={{ JPY: 250000, CAD: 400 }}
          lastMonth={{
            month: "2026-11",
            summary: { totals: { JPY: 42300 }, byCategory: { food: { JPY: 42300 } } },
          }}
        />
      </ToastProvider>,
    );
    await v.settled();
    const row = document.querySelector(".CategoryManager__row--selected")!;
    const ref = row.querySelector(".CategoryManager__cell--ref")!;
    expect(getComputedStyle(ref).color).toBe(getComputedStyle(row).color);
    expect(
      document.querySelectorAll(".BudgetTotal .RemoveButton:not(.RemoveButton--spacer)"),
    ).toHaveLength(2);
    await v.snapshot("categories wide selected row with last month");
  });

  // A short wide window with a total in every currency: the band would fill the space
  // between header and footer, so it isn't pinned and every category stays reachable.
  // With one total it fits, and stays pinned.
  it("categories: the monthly total pins only when it leaves the list room", async () => {
    const render = (totals: Ledger["monthlyBudget"]) =>
      v.render(
        <ToastProvider>
          <CategoryManager
            isOpen
            categories={CATEGORIES}
            defaultCurrency="JPY"
            onClose={() => {}}
            onSave={async () => {}}
            checkInUse={async () => false}
            totals={totals}
          />
        </ToastProvider>,
      );
    const top = () => document.querySelector<HTMLElement>(".CategoryManager__top")!;

    // One total in a roomy window: pinned.
    await page.viewport(1100, 800);
    render({ JPY: 1000 });
    await v.settled();
    expect(document.querySelector(".CategoryManager--wide")).not.toBeNull();
    expect(getComputedStyle(top()).position).toBe("sticky");

    // A short window with a total in every currency: not pinned, and the last category
    // can still be reached and tapped.
    await page.viewport(844, 390);
    render(Object.fromEntries(CURRENCIES.map((c) => [c, 1000])));
    await v.settled();
    await expect.poll(() => getComputedStyle(top()).position).toBe("static");
    const scroller = document.querySelector<HTMLElement>(".Modal__content")!;
    scroller.scrollTo(0, scroller.scrollHeight);
    await v.settled();
    const last = [...document.querySelectorAll<HTMLElement>(".CategoryManager__select")].at(-1)!;
    const box = last.getBoundingClientRect();
    expect(
      document.elementFromPoint(box.left + 20, box.top + box.height / 2)?.closest("button"),
    ).toBe(last);
  });

  it("import: the file, a possible duplicate and the category mapping", async () => {
    await page.viewport(PHONE.width, PHONE.height);
    v.render(
      <ToastProvider>
        <ImportModal isOpen ledger={LEDGER} onClose={() => {}} />
      </ToastProvider>,
    );
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    const transfer = new DataTransfer();
    transfer.items.add(new File([MF], "moneyforward-nov.csv", { type: "text/csv" }));
    input.files = transfer.files;
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await vi.waitFor(() => expect(document.body.textContent).toContain("already logged?"));
    await v.settled();
    expect(document.querySelectorAll('[aria-label="Possible duplicates"] .Check')).toHaveLength(1);
    // a2's category isn't in this log, so it's skipped; a3 waits to be ticked.
    expect(button("import 1 entry")).toBeDefined();
    await v.snapshot("import phone");
  });

  it("import into a log that splits costs: which categories split with it", async () => {
    await page.viewport(PHONE.width, PHONE.height);
    const splitLedger = {
      ...LEDGER,
      memberUids: ["uid-1", "uid-2"],
      split: { on: true, since: "2024-11-01" },
      categories: [...LEDGER.categories, { id: "hobby", name: "hobbies", order: 2 }],
    } as unknown as Ledger;
    window.localStorage.setItem(
      "ML__importMapping_L1_moneyforward",
      JSON.stringify({ "趣味・娯楽": "hobby" }),
    );
    window.localStorage.setItem("ML__importShared_L1_moneyforward", JSON.stringify(["食費"]));
    v.render(
      <ToastProvider>
        <ImportModal isOpen ledger={splitLedger} onClose={() => {}} />
      </ToastProvider>,
    );
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    const transfer = new DataTransfer();
    transfer.items.add(new File([MF], "moneyforward-nov.csv", { type: "text/csv" }));
    input.files = transfer.files;
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await vi.waitFor(() => expect(document.body.textContent).toContain("split with the log"));
    await v.settled();
    const scroller = document.querySelector<HTMLElement>(".Modal__body")!;
    scroller.scrollTo(0, scroller.scrollHeight);
    await v.settled();
    expect(document.querySelectorAll('[aria-label="Split with the log"] .Check')).toHaveLength(2);
    await v.snapshot("import split phone");
    window.localStorage.clear();
  });

  it("import money in, transfers as loans and paybacks with someone in the log", async () => {
    await page.viewport(PHONE.width, PHONE.height);
    const MONEY = [
      "計算対象,日付,内容,金額（円）,保有金融機関,大項目,中項目,メモ,振替,ID",
      "1,2024/11/03,ローソン,-1280,カード,食費,食料品,,0,b1",
      "1,2024/11/05,ローソン返品,300,カード,食費,,,0,b2",
      "1,2024/11/06,給与,200000,銀行,収入,給与,,0,b3",
      "1,2024/11/07,ボーへ,-5000,銀行,未分類,,,1,b4",
      "1,2024/11/20,ボーから,5000,銀行,未分類,,,1,b5",
    ].join("\n");
    const shared = {
      ...LEDGER,
      memberUids: ["uid-1", "uid-2"],
      members: [{ id: "doc-1" }, { id: "doc-2" }],
      split: { on: true, since: "2024-11-01" },
    } as unknown as Ledger;
    window.localStorage.setItem(
      "ML__importMapping_L1_moneyforward",
      JSON.stringify({
        収入: "__income",
        "振替 · ボーへ": "__payments:uid-2",
        "振替 · ボーから": "__payments:uid-2",
      }),
    );
    v.render(
      <ToastProvider>
        <ImportModal isOpen ledger={shared} onClose={() => {}} />
      </ToastProvider>,
    );
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    const transfer = new DataTransfer();
    transfer.items.add(new File([MONEY], "moneyforward-nov.csv", { type: "text/csv" }));
    input.files = transfer.files;
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await vi.waitFor(() => expect(document.body.textContent).toContain("Also coming in"));
    await v.settled();
    expect(button("import 5 entries")).toBeDefined();
    await v.snapshot("import money in phone");
    window.localStorage.clear();
  });
});
