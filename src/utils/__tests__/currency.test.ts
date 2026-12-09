import { describe, it, expect, beforeEach } from "vite-plus/test";
import {
  currenciesByCount,
  currencyName,
  FALLBACK_CURRENCY,
  isCurrency,
  LAST_CURRENCY_KEY,
  ledgerStartCurrency,
  pickLedgerCurrency,
  pickPostCurrency,
  orderCurrencies,
  postStartCurrency,
  readLastCurrency,
} from "@/utils/currency";
import { CURRENCY_LIST } from "@/utils/currencyList";

describe("the currency list", () => {
  it("has every code once, three capital letters each", () => {
    const codes = CURRENCY_LIST.map((c) => c.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const code of codes) expect(code).toMatch(/^[A-Z]{3}$/);
  });

  it("keeps NTD for the New Taiwan dollar, findable as TWD", () => {
    expect(isCurrency("NTD")).toBe(true);
    expect(isCurrency("TWD")).toBe(false);
    expect(CURRENCY_LIST.find((c) => c.code === "NTD")?.alias).toBe("TWD");
  });

  it("knows less common currencies, not made-up or retired ones", () => {
    expect(isCurrency("THB")).toBe(true);
    expect(isCurrency("XOF")).toBe(true);
    expect(isCurrency("DOGE")).toBe(false);
    expect(isCurrency("DEM")).toBe(false);
    expect(isCurrency("thb")).toBe(false);
  });

  it("names currencies, or falls back to the code", () => {
    expect(currencyName("JPY")).toBe("Japanese Yen");
    expect(currencyName("ZZZ")).toBe("ZZZ");
  });
});

describe("orderCurrencies", () => {
  it("puts the common ones first in picker order, then the rest by code, each once", () => {
    expect(orderCurrencies(["THB", "CAD", "AED", "JPY", "CAD"])).toEqual([
      "JPY",
      "CAD",
      "AED",
      "THB",
    ]);
  });
});

describe("currenciesByCount", () => {
  it("orders by count, ties in display order, leaving out zeros", () => {
    const counts = new Map([
      ["THB", 2],
      ["CAD", 2],
      ["USD", 5],
      ["EUR", 0],
    ]);
    expect(currenciesByCount(counts)).toEqual(["USD", "CAD", "THB"]);
  });
});

describe("pickPostCurrency", () => {
  it("prefers the last currency used on this device", () => {
    expect(pickPostCurrency({ defaultCurrency: "CAD", lastCurrency: "EUR" })).toBe("EUR");
  });

  it("falls back to the user's default when nothing valid was used here", () => {
    expect(pickPostCurrency({ defaultCurrency: "CAD" })).toBe("CAD");
    expect(pickPostCurrency({ defaultCurrency: "CAD", lastCurrency: "DOGE" })).toBe("CAD");
  });

  it("falls back to the app default when there's neither", () => {
    expect(pickPostCurrency({})).toBe(FALLBACK_CURRENCY);
    expect(pickPostCurrency({ defaultCurrency: "nope", lastCurrency: null })).toBe(
      FALLBACK_CURRENCY,
    );
  });
});

describe("pickLedgerCurrency", () => {
  it("prefers the user's explicit default", () => {
    expect(pickLedgerCurrency({ defaultCurrency: "CAD", lastCurrency: "EUR" })).toBe("CAD");
  });

  it("falls back to the last-used currency, then the app default", () => {
    expect(pickLedgerCurrency({ lastCurrency: "EUR" })).toBe("EUR");
    expect(pickLedgerCurrency({ defaultCurrency: "DOGE", lastCurrency: "EUR" })).toBe("EUR");
    expect(pickLedgerCurrency({})).toBe(FALLBACK_CURRENCY);
  });
});

describe("device-backed helpers", () => {
  beforeEach(() => localStorage.clear());

  it("readLastCurrency ignores junk", () => {
    expect(readLastCurrency()).toBeUndefined();
    localStorage.setItem(LAST_CURRENCY_KEY, "DOGE");
    expect(readLastCurrency()).toBeUndefined();
    localStorage.setItem(LAST_CURRENCY_KEY, "GBP");
    expect(readLastCurrency()).toBe("GBP");
  });

  it("postStartCurrency and ledgerStartCurrency read this device", () => {
    localStorage.setItem(LAST_CURRENCY_KEY, "GBP");
    expect(postStartCurrency({ defaultCurrency: "USD" })).toBe("GBP");
    expect(ledgerStartCurrency({ defaultCurrency: "USD" })).toBe("USD");
    expect(ledgerStartCurrency(undefined)).toBe("GBP");
  });
});
