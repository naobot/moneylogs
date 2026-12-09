import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { getByRole } from "@testing-library/dom";

const me = vi.hoisted(() => ({
  user: null as null | { id: string; defaultCurrency?: string; currencies?: string[] },
}));
vi.mock("@/contexts/currentUserContextObject", () => ({
  useMaybeCurrentUser: () => ({ user: me.user }),
}));
const updateUserFields = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/hooks/useUserQuery", () => ({ updateUserFields }));
const track = vi.hoisted(() => vi.fn());
vi.mock("@/utils/analytics", () => ({ track }));

import CurrencySelect from "@/components/CurrencySelect";
import Amount from "@/components/Amount";
import { choose, optionsOf, searchAndChoose } from "@/test/select";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  me.user = { id: "u1", defaultCurrency: "CAD", currencies: ["CAD", "JPY"] };
  updateUserFields.mockClear();
  track.mockClear();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const values = (select: HTMLElement) => optionsOf(select).map((o) => o.value);

describe("CurrencySelect", () => {
  it("offers your own currencies, plus the log's and the current one", () => {
    act(() =>
      root.render(
        <CurrencySelect id="c" label="currency" value="EUR" onChange={() => {}} extra={["KRW"]} />,
      ),
    );
    expect(values(getByRole(container, "combobox", { name: "currency" }))).toEqual([
      "CAD",
      "JPY",
      "KRW",
      "EUR",
    ]);
  });

  it("adds a currency found by search to your own", async () => {
    const onChange = vi.fn();
    act(() =>
      root.render(<CurrencySelect id="c" label="currency" value="CAD" onChange={onChange} />),
    );
    searchAndChoose(getByRole(container, "combobox", { name: "currency" }), "baht", "THB");
    expect(onChange).toHaveBeenCalledWith("THB");
    await vi.waitFor(() =>
      expect(updateUserFields).toHaveBeenCalledWith("u1", { currencies: ["CAD", "JPY", "THB"] }),
    );
    expect(track).toHaveBeenCalledWith("add_currency");
  });

  it("leaves the list to the form when it doesn't remember", async () => {
    const onChange = vi.fn();
    act(() =>
      root.render(
        <CurrencySelect id="c" label="currency" value="CAD" onChange={onChange} remember={false} />,
      ),
    );
    searchAndChoose(getByRole(container, "combobox", { name: "currency" }), "baht", "THB");
    expect(onChange).toHaveBeenCalledWith("THB");
    await new Promise((r) => setTimeout(r, 0));
    expect(updateUserFields).not.toHaveBeenCalled();
  });

  it("doesn't write when you pick one you already use", () => {
    const onChange = vi.fn();
    act(() =>
      root.render(<CurrencySelect id="c" label="currency" value="CAD" onChange={onChange} />),
    );
    choose(getByRole(container, "combobox", { name: "currency" }), "JPY");
    expect(onChange).toHaveBeenCalledWith("JPY");
    expect(updateUserFields).not.toHaveBeenCalled();
  });

  it("still picks for someone signed out, without writing", () => {
    me.user = null;
    const onChange = vi.fn();
    act(() =>
      root.render(<CurrencySelect id="c" label="currency" value="JPY" onChange={onChange} />),
    );
    searchAndChoose(getByRole(container, "combobox", { name: "currency" }), "thb", "THB");
    expect(onChange).toHaveBeenCalledWith("THB");
    expect(updateUserFields).not.toHaveBeenCalled();
  });
});

describe("Amount's currency cell", () => {
  it("leaves out currencies already on the post, in the list and the search", () => {
    act(() =>
      root.render(
        <Amount
          label="amount"
          value=""
          onChange={() => {}}
          currency="JPY"
          onCurrencyChange={() => {}}
          excludeCurrencies={["JPY", "CAD"]}
        />,
      ),
    );
    const select = getByRole(container, "combobox", { name: "Currency" });
    expect(values(select)).toEqual(["JPY"]);
    expect(() => searchAndChoose(select, "canad", "CAD")).toThrow(/no option "CAD"/);
  });
});
