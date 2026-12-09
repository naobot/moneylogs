import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";

const me = vi.hoisted(() => ({
  user: null as null | Record<string, unknown>,
  ledgers: [] as { id: string; defaultCurrency: string }[],
  summaries: {} as Record<string, { totals: Record<string, number> } | null>,
  // What each render asked for, to check the reads stay bounded.
  ledgersEnabled: [] as boolean[],
  summaryIds: [] as string[][],
}));
vi.mock("@/contexts", () => ({ useCurrentUser: () => ({ user: me.user }) }));
vi.mock("@/hooks/useGetMyLedgers", () => ({
  useGetMyLedgers: ({ enabled }: { enabled: boolean }) => {
    me.ledgersEnabled.push(enabled);
    return { ledgers: me.ledgers, isLoading: false, isSuccess: true, isError: false };
  },
}));
vi.mock("@/hooks/useLedgerMonthTotals", () => ({
  useLedgerMonthSummaries: (ids: string[]) => {
    me.summaryIds.push(ids);
    return Object.fromEntries(ids.map((id) => [id, me.summaries[id] ?? { totals: {} }]));
  },
}));
const updateUserFields = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => {}));
vi.mock("@/hooks/useUserQuery", () => ({ updateUserFields }));
const showToast = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useToastContext", () => ({ useToastContext: () => ({ showToast }) }));
const track = vi.hoisted(() => vi.fn());
vi.mock("@/utils/analytics", () => ({ track }));
vi.mock("firebase/firestore", () => ({ serverTimestamp: () => "<now>" }));

import CurrenciesIntro from "../CurrenciesIntro";
import { shouldShowCurrenciesIntro, suggestedOtherCurrencies } from "../currenciesIntroRules";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("shouldShowCurrenciesIntro", () => {
  const user = { defaultCurrency: "CAD", tutorials: {} };

  it("is for existing accounts with a default, on Home, until seen", () => {
    expect(shouldShowCurrenciesIntro(user, "/dashboard")).toBe(true);
    expect(shouldShowCurrenciesIntro(user, "/l/abc")).toBe(false);
    expect(
      shouldShowCurrenciesIntro({ ...user, tutorials: { currenciesIntro: {} } }, "/dashboard"),
    ).toBe(false);
    // The default-currency prompt goes first.
    expect(shouldShowCurrenciesIntro({ tutorials: {} }, "/dashboard")).toBe(false);
    expect(shouldShowCurrenciesIntro({ ...user, onboardingPending: true }, "/dashboard")).toBe(
      false,
    );
    expect(shouldShowCurrenciesIntro(null, "/dashboard")).toBe(false);
  });
});

describe("suggestedOtherCurrencies", () => {
  it("finds what their logs use, without the default", () => {
    expect(
      suggestedOtherCurrencies({
        user: { defaultCurrency: "CAD" },
        defaultCurrency: "CAD",
        ledgerCurrencies: ["CAD", "JPY"],
        monthTotals: [{ CAD: 40, THB: 300 }, { EUR: 0 }],
        lastCurrency: "USD",
      }),
    ).toEqual(["JPY", "USD", "THB"]);
  });

  it("keeps a list they already saved", () => {
    expect(
      suggestedOtherCurrencies({
        user: { defaultCurrency: "CAD", currencies: ["CAD", "GBP"] },
        defaultCurrency: "CAD",
        ledgerCurrencies: ["JPY"],
        monthTotals: [],
      }),
    ).toEqual(["GBP"]);
  });
});

describe("CurrenciesIntro", () => {
  let root: Root;
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    me.user = { id: "doc-1", defaultCurrency: "CAD", tutorials: {} };
    me.ledgers = [{ id: "l1", defaultCurrency: "CAD" }];
    me.summaries = { l1: { totals: { CAD: 20, JPY: 900 } } };
    me.ledgersEnabled = [];
    me.summaryIds = [];
    updateUserFields.mockClear();
    track.mockClear();
    root = createRoot(document.createElement("div"));
  });
  afterEach(() => {
    act(() => root.unmount());
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  const render = (path = "/dashboard") =>
    act(() =>
      root.render(
        <MemoryRouter initialEntries={[path]}>
          <CurrenciesIntro />
        </MemoryRouter>,
      ),
    );
  const isOpen = () => !!document.querySelector(".CurrenciesIntro");
  const button = (text: string) =>
    [...document.querySelectorAll("button")].find((b) => b.textContent === text)!;
  const listed = () =>
    [...document.querySelectorAll(".CurrencyList__code")].map((el) => el.textContent);

  it("opens on Home once settled, records it as seen, and starts on what the logs use", () => {
    render();
    expect(isOpen()).toBe(false);
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(isOpen()).toBe(true);
    expect(updateUserFields).toHaveBeenCalledWith("doc-1", {
      "tutorials.currenciesIntro": "<now>",
    });
    expect(listed()).toEqual(["JPY"]);
  });

  it("never opens off Home", () => {
    render("/me");
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(isOpen()).toBe(false);
  });

  it("saves the confirmed list, the default first", async () => {
    render();
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    await act(async () => button("Save my currencies").click());
    expect(updateUserFields).toHaveBeenLastCalledWith("doc-1", { currencies: ["CAD", "JPY"] });
    expect(track).toHaveBeenCalledWith("currencies_intro", { result: "save" });
    expect(isOpen()).toBe(false);
  });

  it("closing keeps things as they were", () => {
    render();
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    act(() => {
      button("close").click();
    });
    expect(isOpen()).toBe(false);
    expect(updateUserFields).toHaveBeenCalledTimes(1); // only the seen flag
    expect(track).toHaveBeenCalledWith("currencies_intro", { result: "closed" });
  });

  it("reads only the newest few logs, and stops once it opens (PR #407 review)", () => {
    me.ledgers = Array.from({ length: 10 }, (_, i) => ({ id: `l${i}`, defaultCurrency: "CAD" }));
    render();
    expect(Math.max(...me.summaryIds.map((ids) => ids.length))).toBe(6);
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(isOpen()).toBe(true);
    expect(me.ledgersEnabled.at(-1)).toBe(false);
    expect(me.summaryIds.at(-1)).toEqual([]);
  });
});
