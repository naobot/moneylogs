import { act } from "react";

/**
 * Helpers for the drawn selects (SelectButton under Select, InlineSelect and Amount's
 * currency): the closed control is a combobox button carrying its value as `value`,
 * and the open list is a listbox in a portal.
 */

/** The open list a select controls, or null while it's closed. */
export const listOf = (select: HTMLElement): HTMLElement | null => {
  const id = select.getAttribute("aria-controls");
  return id ? document.getElementById(id) : null;
};

const optionEls = (select: HTMLElement) =>
  Array.from(listOf(select)?.querySelectorAll<HTMLElement>("[role=option]") ?? []);

/** The chosen value. */
export const valueOf = (select: HTMLElement) => (select as HTMLButtonElement).value;

/** Opens the list, reads its options, and closes it again. */
export const optionsOf = (select: HTMLElement) => {
  act(() => select.click());
  const options = optionEls(select).map((o) => ({
    value: o.getAttribute("data-value") ?? "",
    label: o.textContent ?? "",
    disabled: o.getAttribute("aria-disabled") === "true",
  }));
  act(() => {
    select.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
  return options;
};

/** Opens the list and presses the option with this value. */
export const choose = (select: HTMLElement, value: string) => {
  act(() => select.click());
  const option = optionEls(select).find((o) => o.getAttribute("data-value") === value);
  if (!option) throw new Error(`no option "${value}" in ${select.outerHTML}`);
  act(() => option.click());
};

/** The open list's search line (a searchable select), or null. */
export const searchOf = (select: HTMLElement): HTMLInputElement | null => {
  const id = select.getAttribute("aria-controls");
  return id
    ? document.querySelector<HTMLInputElement>(`[aria-controls="${id}"]:not(button)`)
    : null;
};

/** Opens the list, types into its search line, and presses the option with this value. */
export const searchAndChoose = (select: HTMLElement, query: string, value: string) => {
  if (!listOf(select)) act(() => select.click());
  const input = searchOf(select);
  if (!input) throw new Error(`no search line in ${select.outerHTML}`);
  act(() => {
    input.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, query);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const option = optionEls(select).find((o) => o.getAttribute("data-value") === value);
  if (!option) throw new Error(`no option "${value}" for "${query}"`);
  act(() => option.click());
};
