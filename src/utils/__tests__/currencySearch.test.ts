import { describe, expect, it } from "vite-plus/test";
import { CURRENCIES } from "@/utils/currency";
import {
  currencyListToSave,
  findCurrencies,
  MAX_FINDS,
  otherCurrencies,
  userCurrencies,
  withCurrency,
} from "@/utils/currencySearch";

const codes = (query: string, opts?: Parameters<typeof findCurrencies>[1]) =>
  findCurrencies(query, opts).map((c) => c.code);

describe("userCurrencies", () => {
  it("puts the default first, then the rest of your own, each once", () => {
    expect(userCurrencies({ defaultCurrency: "CAD", currencies: ["JPY", "CAD", "THB"] })).toEqual([
      "CAD",
      "JPY",
      "THB",
    ]);
  });

  it("offers the common ones until you've set your own", () => {
    expect(userCurrencies(undefined)).toEqual(CURRENCIES);
    expect(userCurrencies({ defaultCurrency: "THB" })).toEqual(["THB", ...CURRENCIES]);
  });

  it("drops codes it doesn't know", () => {
    expect(userCurrencies({ currencies: ["JPY", "DOGE"] })).toEqual(["JPY"]);
  });
});

describe("withCurrency", () => {
  it("adds a new code at the end, keeping your list", () => {
    expect(withCurrency({ defaultCurrency: "CAD", currencies: ["CAD", "JPY"] }, "THB")).toEqual([
      "CAD",
      "JPY",
      "THB",
    ]);
  });

  it("is null for one you already use", () => {
    expect(withCurrency({ currencies: ["CAD"] }, "CAD")).toBeNull();
  });

  it("keeps the common ones for someone who never set a list", () => {
    expect(withCurrency({ defaultCurrency: "JPY" }, "THB")).toEqual([...CURRENCIES, "THB"]);
  });
});

describe("findCurrencies", () => {
  it("finds by code first, then by name", () => {
    expect(codes("thb")[0]).toBe("THB");
    expect(codes("baht")).toEqual(["THB"]);
    expect(codes("yen")).toEqual(["JPY"]);
  });

  it("finds NTD by its ISO code and by country", () => {
    expect(codes("twd")).toEqual(["NTD"]);
    expect(codes("taiwan")).toEqual(["NTD"]);
  });

  it("ignores case and accents", () => {
    expect(codes("BOLIVAR")).toContain("VES");
    expect(codes("bolívar")).toContain("VES");
  });

  it("puts your own before others at the same rank", () => {
    expect(codes("dollar")[0]).toBe("AUD");
    expect(codes("dollar", { mine: ["NZD", "CAD"] }).slice(0, 2)).toEqual(["NZD", "CAD"]);
  });

  it("leaves out excluded codes, and finds nothing for nothing", () => {
    expect(codes("yen", { exclude: ["JPY"] })).toEqual([]);
    expect(codes("  ")).toEqual([]);
  });

  it("caps a broad search", () => {
    expect(codes("a").length).toBe(MAX_FINDS);
  });
});

describe("otherCurrencies + currencyListToSave", () => {
  it("shows your list without the default", () => {
    expect(otherCurrencies({ defaultCurrency: "CAD", currencies: ["CAD", "JPY"] }, "CAD")).toEqual([
      "JPY",
    ]);
    // A default picked but not saved yet comes out of the others too.
    expect(otherCurrencies({ defaultCurrency: "CAD", currencies: ["CAD", "JPY"] }, "JPY")).toEqual([
      "CAD",
    ]);
  });

  it("saves the default first, each code once, real ones only", () => {
    expect(currencyListToSave("EUR", ["GBP", "EUR", "DOGE", "GBP"])).toEqual(["EUR", "GBP"]);
  });
});
