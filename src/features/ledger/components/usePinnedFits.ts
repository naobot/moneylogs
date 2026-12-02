import { useEffect, useState } from "react";

/**
 * Whether `el` is short enough to pin inside the modal that scrolls it: at most
 * `maxShare` of the modal's height, so whatever scrolls beneath it (the categories)
 * always has room to be reached. Re-measured as either changes size (more currencies,
 * a rotated phone, a shorter window). Pinning or not doesn't change its height.
 */
export const usePinnedFits = (el: HTMLElement | null | undefined, maxShare = 0.4): boolean => {
  const [fits, setFits] = useState(true);
  useEffect(() => {
    const scroller = el?.closest<HTMLElement>(".Modal__content");
    if (!el || !scroller || typeof ResizeObserver === "undefined") return;
    const check = () => setFits(el.offsetHeight <= scroller.clientHeight * maxShare);
    const observer = new ResizeObserver(check);
    observer.observe(el);
    observer.observe(scroller);
    check();
    return () => observer.disconnect();
  }, [el, maxShare]);
  return fits;
};
