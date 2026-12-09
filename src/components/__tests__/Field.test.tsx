import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { act, ReactNode } from "react";
import { createRoot, Root } from "react-dom/client";
import { getByRole, queryByText } from "@testing-library/dom";
import Field from "@/components/Field";
import TextArea from "@/components/TextArea";
import Select, { InlineSelect } from "@/components/Select";
import Amount from "@/components/Amount";
import { choose, listOf, optionsOf, searchAndChoose, searchOf, valueOf } from "@/test/select";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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

const render = (ui: ReactNode) => act(() => root.render(ui));

/** React listens for the native input event; set the value the way the browser does. */
const type = (el: HTMLInputElement | HTMLTextAreaElement, value: string) =>
  act(() => {
    const proto = Object.getPrototypeOf(el) as object;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });

describe("Field", () => {
  it("is named by its visible label and described by its hint", () => {
    render(<Field label="log name" hint="you can change it later" value="" onChange={() => {}} />);
    const input = getByRole(container, "textbox", { name: "log name" });
    expect(input).toHaveAccessibleDescription("you can change it later");
    expect(input).not.toHaveAttribute("aria-invalid");
  });

  it("says what's wrong instead of the hint, and marks itself invalid", () => {
    render(
      <Field
        label="log name"
        hint="you can change it later"
        error="give the log a name"
        value=""
        onChange={() => {}}
      />,
    );
    const input = getByRole(container, "textbox", { name: "log name" });
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription("give the log a name");
    expect(queryByText(container, "you can change it later")).toBeNull();
    expect(container.querySelector(".Field")).toHaveClass("Field--invalid");
  });

  it("draws a date as a chosen (solid) box", () => {
    render(<Field label="starts" type="date" value="2026-11-26" onChange={() => {}} />);
    expect(container.querySelector(".Field__box")).toHaveClass("Field__box--chosen");
  });

  it("passes typing through", () => {
    const onChange = vi.fn();
    render(<Field label="log name" value="" onChange={onChange} />);
    type(getByRole(container, "textbox", { name: "log name" }) as HTMLInputElement, "tokyo");
    expect(onChange).toHaveBeenCalled();
  });
});

describe("TextArea", () => {
  it("says markdown is ok and counts against the limit", () => {
    render(<TextArea label="post" value="hello" onChange={() => {}} markdown maxLength={2000} />);
    expect(getByRole(container, "textbox", { name: "post" })).toHaveAttribute("maxlength", "2000");
    expect(container.querySelector(".Field__footer")).toHaveTextContent("markdown ok");
    expect(container.querySelector(".Field__count")).toHaveTextContent("5 / 2000");
  });

  it("only counts near the limit when asked to", () => {
    render(
      <TextArea
        label="comment"
        value="short"
        onChange={() => {}}
        maxLength={400}
        counter="near-limit"
      />,
    );
    expect(container.querySelector(".Field__count")).toBeNull();
    render(
      <TextArea
        label="comment"
        value={"x".repeat(320)}
        onChange={() => {}}
        maxLength={400}
        counter="near-limit"
      />,
    );
    expect(container.querySelector(".Field__count")).toHaveTextContent("320 / 400");
  });

  it("marks the count when it's full", () => {
    render(<TextArea label="comment" value={"x".repeat(10)} onChange={() => {}} maxLength={10} />);
    expect(container.querySelector(".Field__count")).toHaveClass("Field__count--full");
  });
});

describe("Select", () => {
  const OPTIONS = [
    { value: "groceries", label: "groceries" },
    { value: "dining", label: "dining out" },
  ];

  const key = (el: HTMLElement, k: string, init: KeyboardEventInit = {}) =>
    act(() => {
      el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, ...init }));
    });
  const activeOption = (select: HTMLElement) =>
    document.getElementById(select.getAttribute("aria-activedescendant") ?? "");

  it("is a combobox named by its label, reporting the chosen value", () => {
    const onChange = vi.fn();
    render(<Select label="category" value="groceries" onChange={onChange} options={OPTIONS} />);
    const select = getByRole(container, "combobox", { name: "category" });
    expect(valueOf(select)).toBe("groceries");
    expect(select).toHaveTextContent("groceries");
    choose(select, "dining");
    expect(onChange).toHaveBeenCalledWith("dining");
    expect(listOf(select)).toBeNull();
  });

  it("opens its own list, the chosen option selected, and closes on a second press", () => {
    render(<Select label="category" value="dining" onChange={() => {}} options={OPTIONS} />);
    const select = getByRole(container, "combobox", { name: "category" });
    expect(select).toHaveAttribute("aria-expanded", "false");
    act(() => select.click());
    expect(select).toHaveAttribute("aria-expanded", "true");
    const list = listOf(select)!;
    expect(list).toHaveAttribute("role", "listbox");
    const options = Array.from(list.querySelectorAll("[role=option]"));
    expect(options.map((o) => o.textContent)).toEqual(["groceries", "dining out"]);
    expect(options[1]).toHaveAttribute("aria-selected", "true");
    expect(activeOption(select)).toBe(options[1]);
    act(() => select.click());
    expect(listOf(select)).toBeNull();
  });

  it("moves with the arrow keys, skipping disabled options, and picks with Enter", () => {
    const onChange = vi.fn();
    render(
      <Select
        label="category"
        value="a"
        onChange={onChange}
        options={[
          { value: "a", label: "a" },
          { value: "b", label: "b", disabled: true },
          { value: "c", label: "c" },
        ]}
      />,
    );
    const select = getByRole(container, "combobox", { name: "category" });
    key(select, "ArrowDown");
    expect(listOf(select)).not.toBeNull();
    expect(activeOption(select)).toHaveTextContent("a");
    key(select, "ArrowDown");
    expect(activeOption(select)).toHaveTextContent("c");
    key(select, "ArrowDown");
    expect(activeOption(select)).toHaveTextContent("c");
    key(select, "Enter");
    expect(onChange).toHaveBeenCalledWith("c");
    expect(listOf(select)).toBeNull();
  });

  it("ignores a press on a disabled option", () => {
    const onChange = vi.fn();
    render(
      <Select
        label="category"
        value="a"
        onChange={onChange}
        options={[
          { value: "a", label: "a" },
          { value: "b", label: "b", disabled: true },
        ]}
      />,
    );
    const select = getByRole(container, "combobox", { name: "category" });
    act(() => select.click());
    const b = listOf(select)!.querySelector<HTMLElement>("[data-value=b]")!;
    expect(b).toHaveAttribute("aria-disabled", "true");
    act(() => b.click());
    expect(onChange).not.toHaveBeenCalled();
    expect(listOf(select)).not.toBeNull();
  });

  it("closes on Escape without letting it reach a sheet behind", () => {
    const onDocumentKey = vi.fn();
    document.addEventListener("keydown", onDocumentKey);
    render(<Select label="category" value="dining" onChange={() => {}} options={OPTIONS} />);
    const select = getByRole(container, "combobox", { name: "category" });
    act(() => select.click());
    key(select, "Escape");
    document.removeEventListener("keydown", onDocumentKey);
    expect(listOf(select)).toBeNull();
    expect(onDocumentKey).not.toHaveBeenCalled();
  });

  it("picks by typing while closed, as a native select does", () => {
    const onChange = vi.fn();
    render(<Select label="category" value="groceries" onChange={onChange} options={OPTIONS} />);
    const select = getByRole(container, "combobox", { name: "category" });
    key(select, "d");
    expect(onChange).toHaveBeenCalledWith("dining");
    expect(listOf(select)).toBeNull();
  });

  it("doesn't open while disabled", () => {
    render(
      <Select label="category" value="dining" onChange={() => {}} options={OPTIONS} disabled />,
    );
    const select = getByRole(container, "combobox", { name: "category" });
    act(() => select.click());
    key(select, "ArrowDown");
    expect(listOf(select)).toBeNull();
  });

  it("shows its prompt, muted, until something is chosen", () => {
    render(
      <Select
        label="category"
        value=""
        onChange={() => {}}
        options={OPTIONS}
        placeholder="pick a category…"
      />,
    );
    const select = getByRole(container, "combobox", { name: "category" });
    expect(select).toHaveTextContent("pick a category…");
    expect(select).toHaveClass("SelectButton--empty");
    expect(optionsOf(select).map((o) => o.value)).toEqual(["groceries", "dining"]);
  });

  it("names an inline select by its aria-label", () => {
    render(
      <InlineSelect
        aria-label="Currency"
        value="JPY"
        onChange={() => {}}
        options={[{ value: "JPY", label: "JPY" }]}
      />,
    );
    expect(getByRole(container, "combobox", { name: "Currency" })).toBeInTheDocument();
  });
});

describe("Select with a search line", () => {
  const OPTIONS = [
    { value: "JPY", label: "JPY" },
    { value: "CAD", label: "CAD" },
  ];
  const FINDS = [
    { value: "THB", label: "THB", detail: "Thai Baht" },
    { value: "TND", label: "TND", detail: "Tunisian Dinar" },
  ];
  const search = {
    label: "find a currency",
    empty: "no currency matches",
    find: (q: string) => FINDS.filter((o) => o.label.toLowerCase().startsWith(q.toLowerCase())),
  };
  const key = (el: HTMLElement, k: string) =>
    act(() => {
      el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
    });
  const optionTexts = (select: HTMLElement) =>
    Array.from(listOf(select)!.querySelectorAll("[role=option]")).map((o) => o.textContent);

  it("shows the options until something's typed, then what the search finds", () => {
    const onChange = vi.fn();
    render(
      <Select label="currency" value="JPY" onChange={onChange} options={OPTIONS} search={search} />,
    );
    const select = getByRole(container, "combobox", { name: "currency" });
    act(() => select.click());
    expect(optionTexts(select)).toEqual(["JPY", "CAD"]);
    expect(searchOf(select)).toHaveAccessibleName("find a currency");
    // Opening doesn't move focus into the search (no phone keyboard on every open).
    expect(document.activeElement).not.toBe(searchOf(select));
    searchAndChoose(select, "th", "THB");
    expect(onChange).toHaveBeenCalledWith("THB");
    expect(listOf(select)).toBeNull();
    expect(document.activeElement).toBe(select);
  });

  it("starts a search when a letter is typed with the list open, and picks with Enter", () => {
    const onChange = vi.fn();
    render(
      <Select label="currency" value="JPY" onChange={onChange} options={OPTIONS} search={search} />,
    );
    const select = getByRole(container, "combobox", { name: "currency" });
    act(() => select.focus());
    key(select, "ArrowDown");
    key(select, "t");
    const input = searchOf(select)!;
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe("t");
    expect(optionTexts(select)).toEqual(["THBThai Baht", "TNDTunisian Dinar"]);
    key(input, "ArrowDown");
    key(input, "Enter");
    expect(onChange).toHaveBeenCalledWith("TND");
    expect(document.activeElement).toBe(select);
  });

  it("says when nothing matches", () => {
    render(
      <Select label="currency" value="JPY" onChange={() => {}} options={OPTIONS} search={search} />,
    );
    const select = getByRole(container, "combobox", { name: "currency" });
    act(() => select.click());
    act(() => {
      select.focus();
      select.dispatchEvent(new KeyboardEvent("keydown", { key: "x", bubbles: true }));
    });
    expect(queryByText(document.body, "no currency matches")).not.toBeNull();
  });

  it("doesn't count moving into its search as leaving the control", () => {
    const onBlur = vi.fn();
    render(
      <>
        <InlineSelect
          aria-label="currency"
          value="JPY"
          onChange={() => {}}
          options={OPTIONS}
          search={search}
          onBlur={onBlur}
        />
        <button type="button">elsewhere</button>
      </>,
    );
    const select = getByRole(container, "combobox", { name: "currency" });
    act(() => select.focus());
    key(select, "ArrowDown");
    key(select, "t");
    expect(onBlur).not.toHaveBeenCalled();
    act(() => getByRole(container, "button", { name: "elsewhere" }).focus());
    expect(onBlur).toHaveBeenCalledTimes(1);
    expect(onBlur.mock.calls[0][0].currentTarget).toBe(select);
  });

  it("Escape in the search closes the list and returns to the button", () => {
    render(
      <Select label="currency" value="JPY" onChange={() => {}} options={OPTIONS} search={search} />,
    );
    const select = getByRole(container, "combobox", { name: "currency" });
    act(() => select.focus());
    key(select, "ArrowDown");
    key(select, "t");
    key(searchOf(select)!, "Escape");
    expect(listOf(select)).toBeNull();
    expect(document.activeElement).toBe(select);
  });
});

describe("Amount", () => {
  it("is a decimal field named by its label, with a fixed currency cell", () => {
    render(<Amount label="amount" value="2180" onChange={() => {}} currency="JPY" />);
    const input = getByRole(container, "textbox", { name: "amount" });
    expect(input).toHaveAttribute("inputmode", "decimal");
    expect(container.querySelector(".Amount__currency")).toHaveTextContent("JPY");
    expect(container.querySelector("[role=combobox]")).toBeNull();
  });

  it("lets the currency be picked when it can change", () => {
    const onCurrency = vi.fn();
    render(
      <Amount
        label="amount"
        value=""
        onChange={() => {}}
        currency="JPY"
        onCurrencyChange={onCurrency}
      />,
    );
    const select = getByRole(container, "combobox", { name: "Currency" });
    expect(valueOf(select)).toBe("JPY");
    choose(select, "CAD");
    expect(onCurrency).toHaveBeenCalledWith("CAD");
  });
  it("closes its currency list when the number is tapped", () => {
    render(
      <Amount
        label="amount"
        value=""
        onChange={() => {}}
        currency="JPY"
        onCurrencyChange={() => {}}
      />,
    );
    const select = getByRole(container, "combobox", { name: "Currency" });
    act(() => select.click());
    expect(listOf(select)).not.toBeNull();
    const input = getByRole(container, "textbox", { name: "amount" });
    act(() => {
      input.dispatchEvent(new Event("pointerdown", { bubbles: true }));
      input.focus();
    });
    expect(listOf(select)).toBeNull();
  });
});
