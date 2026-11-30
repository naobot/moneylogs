import { describe, it, expect, vi, beforeEach, afterEach } from "vite-plus/test";
import { act } from "react";

// S13: the share card sheet, phone and wide (640px, card beside the options).
vi.mock("@/config/firebase-config", () => ({
  auth: {},
  db: {},
  storage: {},
  functions: {},
  analytics: null,
}));

const stamp = (ms: number) => ({ toMillis: () => ms, toDate: () => new Date(ms) });

vi.mock("@/contexts", () => ({
  useCurrentUser: () => ({
    user: {
      id: "me",
      userId: "uid-me",
      timezone: "Asia/Tokyo",
      displayName: "nao",
      displayLocation: "tokyo",
    },
  }),
}));
// Midday: the card is about today, with no yesterday | today pick.
vi.mock("@/utils/ledger", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils/ledger")>()),
  hourInTz: () => 13,
}));
vi.mock("@/hooks/useGetLedgerEntries", () => ({
  useGetLedgerEntries: ({ month }: { month: string }) => ({
    entries:
      month === "2026-11"
        ? [
            ["groceries", 2400],
            ["eating", 1800],
            ["transit", 600],
          ].map(([categoryId, amount], i) => ({
            id: `e${i}`,
            amount,
            currency: "JPY",
            categoryId,
            date: "2026-11-26",
            month,
            authorUid: "uid-me",
            authorName: "nao",
          }))
        : [],
    isLoading: false,
    isError: false,
  }),
}));
// The log has no sublogs: their entries (develop's share-sublogs) never load.
vi.mock("@/features/share/useSublogShareEntries", () => ({
  useSublogShareEntries: () => ({ entries: [], isLoading: false, isError: false }),
}));
vi.mock("@/hooks/useNoSpendDays", () => ({
  useNoSpendDays: () => ({ days: new Set(), isSuccess: true, isError: false }),
}));
vi.mock("@/hooks/useToastContext", () => ({ useToastContext: () => ({ showToast: () => {} }) }));
vi.mock("@/features/ledger/buddy/useBuddyMood", () => ({
  useBuddyMood: () => ({ state: { mood: "happy", asleep: false, seed: 1 }, isSuccess: true }),
}));
vi.mock("@/features/ledger/buddy/knickknacks/useUnseenFinds", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/ledger/buddy/knickknacks/useUnseenFinds")>()),
  useKnickKnackFinds: () => ({
    // Two kept things, so there's something to re-roll to.
    data: ["acorn", "persimmon"].map((item, i) => ({
      id: `f${i}`,
      item,
      ledgerId: "l1",
      seenAt: stamp(i),
    })),
    isLoading: false,
  }),
}));

import ShareCardModal from "../ShareCardModal";
import { PHONE, useVisualHarness } from "@/test/visual";

const WIDE = { width: 1440, height: 900 };

const ledger = {
  id: "l1",
  categories: [
    { id: "groceries", name: "Groceries", order: 0 },
    { id: "eating", name: "Eating out", order: 1 },
    { id: "transit", name: "Transit", order: 2 },
  ],
  defaultCurrency: "JPY",
  memberUids: ["uid-me"],
} as unknown as Parameters<typeof ShareCardModal>[0]["ledger"];

const sheet = () => (
  <ShareCardModal card="daily" ledger={ledger} today="2026-11-26" onClose={() => {}} />
);

/** Waits for the card image to be drawn into the preview. */
const drawn = async () => {
  await expect
    .poll(() => document.querySelector<HTMLImageElement>(".ShareCardModal__preview img")?.complete)
    .toBe(true);
};

describe("share card sheet (visual)", () => {
  const v = useVisualHarness();

  // The card's knick-knack is a random pick: the same one every run.
  beforeEach(() => {
    vi.spyOn(Math, "random").mockReturnValue(0.1);
  });
  afterEach(() => {
    vi.mocked(Math.random).mockRestore();
  });

  it("phone: shape, the card on its stage, names and amounts under the pie", async () => {
    await v.viewport(PHONE);
    v.render(sheet());
    await drawn();
    await v.settled();
    const pie = document.querySelector(".ShareCardModal__options > .Check .Check__label")!;
    const nested = document.querySelector(".ShareCardModal__nested .Check__mark")!;
    // The nested marks start right under the pie's words.
    expect(
      Math.abs(nested.getBoundingClientRect().left - pie.getBoundingClientRect().left),
    ).toBeLessThan(1.5);
    expect(document.querySelector(".ShareCardModal .Modal__button--close")).not.toBeNull();
    expect(document.querySelector(".ShareCardModal__reroll")!.textContent).toBe(
      "re-roll knick-knack",
    );
    await v.sizes("share card sheet");
  });

  it("phone: square, without the pie", async () => {
    await v.viewport(PHONE);
    v.render(sheet());
    await drawn();
    act(() =>
      [...document.querySelectorAll<HTMLButtonElement>(".ShareCardModal .Segmented button")]
        .find((b) => b.textContent === "square")!
        .click(),
    );
    act(() => document.querySelector<HTMLInputElement>(".ShareCardModal .Check__input")!.click());
    await drawn();
    await v.settled();
    expect(document.querySelector(".ShareCardModal__nested")).toBeNull();
    await v.sizes("share card sheet square");
  });

  it("wide: a 640px box, the card beside the options", async () => {
    await v.viewport(WIDE);
    v.render(sheet());
    await drawn();
    await v.settled();
    const box = document.querySelector(".ShareCardModal")!.getBoundingClientRect();
    expect(Math.round(box.width)).toBe(640);
    const look = document.querySelector(".ShareCardModal__look")!.getBoundingClientRect();
    const choices = document.querySelector(".ShareCardModal__choices")!.getBoundingClientRect();
    expect(choices.left).toBeGreaterThan(look.right);
    await v.snapshot("share card sheet wide");
  });
});
