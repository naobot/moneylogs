import { RefObject, useLayoutEffect, useState } from "react";

/** Room kept between a popped-open comment and the screen's edges. */
export const POP_MARGIN = 12;

/**
 * Where a popped-open comment's top goes: where the comment already is, moved up only as
 * far as it must to fit its full height on screen, and never above the top margin (a
 * comment taller than the screen scrolls inside instead).
 */
export const popTop = (
  top: number,
  height: number,
  viewportHeight: number,
  margin = POP_MARGIN,
): number => Math.max(margin, Math.min(top, viewportHeight - margin - height));

/**
 * The clip a popped-open comment grows from: the band it covered in the thread, inside
 * its full height (`offset` down from its new top, `from` tall), so it opens out of its
 * old place.
 */
export const growFrom = (offset: number, from: number, height: number): string =>
  `inset(${Math.max(0, offset)}px 0 ${Math.max(0, height - offset - from)}px 0)`;

/** Whether an element's content is taller than its box (it's clipped). */
export const useOverflows = (ref: RefObject<HTMLElement | null>): boolean => {
  const [overflows, overflowsSet] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => overflowsSet(el.scrollHeight > el.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    // The text growing (an image loading, a late font) doesn't resize the box itself.
    for (const child of el.children) observer.observe(child);
    return () => observer.disconnect();
  }, [ref]);
  return overflows;
};
