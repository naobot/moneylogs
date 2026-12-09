import { describe, it, expect } from "vite-plus/test";
import { act } from "react";
import Field from "@/components/Field";
import TextArea from "@/components/TextArea";
import Select, { InlineSelect } from "@/components/Select";
import Amount from "@/components/Amount";
import CurrencySelect from "@/components/CurrencySelect";
import { PHONE, useVisualHarness } from "@/test/visual";

const noop = () => {};
const CATEGORIES = [
  { value: "groceries", label: "groceries" },
  { value: "dining", label: "dining out" },
];

/** Every input state from the Inputs board (C7–C10). */
const Inputs = () => (
  <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
    <Field label="log name" placeholder="e.g. tokyo flat" value="" onChange={noop} />
    <Field label="log name" value="household" onChange={noop} data-focus="field" />
    <Field label="log name" value="" onChange={noop} error="give the log a name" />
    <Field label="log name" value="locked after archive" onChange={noop} disabled />
    <Field label="starts" type="date" value="2026-11-26" onChange={noop} hint="in your timezone" />

    <TextArea
      label="post"
      placeholder="what happened today?"
      value=""
      onChange={noop}
      markdown
      maxLength={2000}
    />
    <TextArea
      label="comment"
      value={
        "found the good bakery by the station.\nsplit the taxi home.\nrain all day.\nbought an umbrella at the konbini.\nworth it."
      }
      onChange={noop}
      markdown
      maxLength={120}
      counter="near-limit"
    />

    <Select label="category" value="groceries" onChange={noop} options={CATEGORIES} />
    <Select
      label="category"
      value="groceries"
      onChange={noop}
      options={CATEGORIES}
      data-focus="select"
    />
    <Select
      label="category"
      value=""
      onChange={noop}
      options={CATEGORIES}
      placeholder="pick a category…"
    />

    <Amount label="amount" value="2,180" onChange={noop} currency="JPY" onCurrencyChange={noop} />
    <Amount label="amount" value="" onChange={noop} currency="CAD" error="enter an amount" />

    <div style={{ display: "flex", gap: 14 }}>
      <InlineSelect
        aria-label="Currency"
        value="JPY"
        onChange={noop}
        options={[{ value: "JPY", label: "JPY" }]}
      />
      <InlineSelect
        aria-label="Period"
        value="month"
        onChange={noop}
        options={[{ value: "month", label: "this month" }]}
      />
    </div>
  </div>
);

describe("Field, TextArea, Select, Amount (visual)", () => {
  const v = useVisualHarness();

  const focusMarked = () =>
    act(() => {
      // One focused field and one focused select, so their 2px states are in the shot.
      v.container.querySelector<HTMLElement>("[data-focus='field']")!.focus();
    });

  it("draws every input state", async () => {
    v.render(<Inputs />);
    focusMarked();
    expect(v.container.querySelectorAll(".Field")).toHaveLength(12);
    await v.sizes("inputs");
  });

  it("shows a focused select's inverted ▴ cell", async () => {
    v.render(<Inputs />);
    act(() => v.container.querySelector<HTMLElement>("[data-focus='select']")!.focus());
    const cell = v.container
      .querySelector("[data-focus='select']")!
      .parentElement!.querySelector(".Select__cell")!;
    expect(getComputedStyle(cell, "::before").content).toBe('"▴"');
    await v.snapshot("inputs · select focused");
  });

  it("opens its own list under the box, the chosen option inverted", async () => {
    const options = [
      ...CATEGORIES,
      { value: "transport", label: "transport" },
      { value: "home", label: "home", disabled: true },
      { value: "edit", label: "edit categories…" },
    ];
    v.render(
      <div style={{ minHeight: 420 }}>
        <Select label="category" value="dining" onChange={noop} options={options} />
      </div>,
    );
    const button = v.container.querySelector<HTMLButtonElement>("[role=combobox]")!;
    // The frame is drawn by the box, not by index.css's button padding and border.
    expect(getComputedStyle(button).paddingRight).toBe("0px");
    expect(getComputedStyle(button).borderRightWidth).toBe("0px");
    act(() => button.click());
    await v.settled();
    const list = document.getElementById(button.getAttribute("aria-controls")!)!;
    const box = button.closest(".Field__box")!.getBoundingClientRect();
    const popover = list.closest(".SelectList")!;
    const panel = popover.getBoundingClientRect();
    // Under the frame, at least as wide as it.
    expect(panel.top).toBeGreaterThanOrEqual(box.bottom);
    expect(panel.left).toBeCloseTo(box.left, 0);
    expect(panel.width).toBeCloseTo(box.width, 0);
    const chosen = list.querySelector('[aria-selected="true"]')!;
    expect(getComputedStyle(chosen).backgroundColor).not.toBe(
      getComputedStyle(popover).backgroundColor,
    );
    await v.sizes("inputs · select open");
    // On a phone too: the same width, not slid sideways.
    await v.viewport(PHONE);
    await v.settled();
    const phoneBox = button.closest(".Field__box")!.getBoundingClientRect();
    const phonePanel = popover.getBoundingClientRect();
    expect(phonePanel.left).toBeCloseTo(phoneBox.left, 0);
    expect(phonePanel.width).toBeCloseTo(phoneBox.width, 0);
  });

  it("searches every currency from the currency list's > line", async () => {
    v.render(
      <div style={{ minHeight: 480 }}>
        <CurrencySelect id="currency" label="currency" value="CAD" onChange={noop} />
      </div>,
    );
    const button = v.container.querySelector<HTMLButtonElement>("[role=combobox]")!;
    act(() => button.click());
    const input = document.querySelector<HTMLInputElement>(".SelectList__search input")!;
    act(() => {
      input.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        input,
        "dollar",
      );
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await v.settled();
    const popover = input.closest(".SelectList")!;
    // The search line stays put while the finds scroll under it.
    expect(getComputedStyle(input.closest(".SelectList__search")!).position).toBe("sticky");
    const detail = popover.querySelector(".SelectList__detail")!;
    expect(getComputedStyle(detail).textTransform).toBe("lowercase");
    await v.sizes("inputs · currency search");
  });

  it("grows a text area from 3 to 8 lines, then scrolls", async () => {
    v.render(<Inputs />);
    const [empty, full] = Array.from(v.container.querySelectorAll<HTMLTextAreaElement>("textarea"));
    const line = parseFloat(getComputedStyle(empty).lineHeight);
    expect(empty.getBoundingClientRect().height).toBeGreaterThanOrEqual(3 * line);
    expect(empty.getBoundingClientRect().height).toBeLessThan(4 * line);
    // Five lines fit under the cap: all of them show, nothing scrolls.
    expect(full.getBoundingClientRect().height).toBeGreaterThanOrEqual(5 * line);
    expect(full.getBoundingClientRect().height).toBeLessThanOrEqual(8 * line + 24);
    expect(full.scrollHeight).toBeLessThanOrEqual(full.clientHeight + 1);
  });

  it("scrolls a text area past 8 lines", async () => {
    v.render(
      <TextArea
        label="post"
        value={Array.from({ length: 14 }, (_, i) => `line ${i}`).join("\n")}
        onChange={noop}
      />,
    );
    const area = v.container.querySelector<HTMLTextAreaElement>("textarea")!;
    const line = parseFloat(getComputedStyle(area).lineHeight);
    expect(area.getBoundingClientRect().height).toBeLessThanOrEqual(8 * line + 24);
    expect(area.scrollHeight).toBeGreaterThan(area.clientHeight);
    expect(getComputedStyle(area).overflowY).toBe("auto");
  });

  it("keeps the text still between rest, focus and error", async () => {
    /**
     * Where the text sits inside a control: its left edge, and vertically its first line
     * (a text area) or its centre line (one-line controls centre their text).
     */
    const textStart = (el: HTMLElement) => {
      const style = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      return {
        x: box.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft),
        y:
          el.tagName === "TEXTAREA"
            ? box.top + parseFloat(style.borderTopWidth) + parseFloat(style.paddingTop)
            : box.top + box.height / 2,
      };
    };
    const controls = (root: Element) =>
      Array.from(root.querySelectorAll<HTMLElement>(".Field__input"));

    const kinds = (error?: string) => (
      <>
        <Field label="a" value="x" onChange={noop} error={error} />
        <TextArea label="b" value="x" onChange={noop} markdown maxLength={10} error={error} />
        <Select
          label="c"
          value="g"
          onChange={noop}
          options={CATEGORIES.slice(0, 1)}
          error={error}
        />
        <Amount label="d" value="1" onChange={noop} currency="JPY" error={error} />
      </>
    );

    v.render(<div style={{ display: "flex", flexDirection: "column", gap: 8 }}>{kinds()}</div>);
    const rest = controls(v.container).map(textStart);
    const focused = controls(v.container).map((el) => {
      act(() => el.focus());
      return textStart(el);
    });
    v.render(
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>{kinds("fix this")}</div>,
    );
    const invalid = controls(v.container).map(textStart);

    const names = ["field", "text area", "select", "amount"];
    rest.forEach((at, i) => {
      // Rows below can shift down by a frame's width; within its own box the text can't.
      expect(focused[i].x, `${names[i]} x on focus`).toBeCloseTo(at.x, 0);
      // Only the focused control changes, so nothing above it moves either.
      expect(focused[i].y, `${names[i]} y on focus`).toBeCloseTo(at.y, 0);
      expect(invalid[i].x, `${names[i]} x in error`).toBeCloseTo(at.x, 0);
    });
  });

  it("themes them in night shift", async () => {
    v.night();
    v.render(<Inputs />);
    await v.snapshot("inputs · night");
  });
});
