/**
 * Which Manage section the nav marks as current, from where each section starts in the
 * scrolling column (offsets from the column's top, in order) and how far it's
 * scrolled. The current one is the last that starts at or above a line a little way
 * down from the top; once the column can't scroll further, the last section, since a
 * short last section never reaches that line.
 */
export const currentSectionIndex = (
  tops: ReadonlyArray<number>,
  scrollTop: number,
  atBottom: boolean,
  line = 24,
): number => {
  if (tops.length === 0) return -1;
  if (atBottom && scrollTop > 0) return tops.length - 1;
  let current = 0;
  tops.forEach((top, i) => {
    if (top <= scrollTop + line) current = i;
  });
  return current;
};

/** A section's name for the nav: its label, without the `!` a danger label starts with. */
export const sectionLabel = (heading: Element | null): string => {
  if (!heading) return "";
  const copy = heading.cloneNode(true) as Element;
  copy.querySelectorAll('[aria-hidden="true"]').forEach((el) => el.remove());
  return (copy.textContent ?? "").trim();
};
