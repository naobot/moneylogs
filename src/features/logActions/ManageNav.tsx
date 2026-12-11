import { RefObject, useCallback, useEffect, useState } from "react";
import cx from "classnames";

import { currentSectionIndex, sectionLabel } from "./manageSections";

type Entry = { label: string; el: HTMLElement; danger: boolean };

// Manage's own sections and the ones a log adds (currency, split costs, sublogs) all
// share this markup: a section with an h4 label, straight inside the column.
const SECTIONS = ":scope > section.LogActions__section";

const sameEntries = (a: Entry[], b: Entry[]) =>
  a.length === b.length && a.every((e, i) => e.el === b[i].el && e.label === b[i].label);

/**
 * Manage's section list on wide screens: one row per section, the one in view inverted,
 * and a tap scrolls the column to it. It reads the sections from the column itself, so
 * whatever a log adds to Manage is listed without being registered, and it keeps up as
 * sections come and go.
 */
export const ManageNav = ({ column }: { column: RefObject<HTMLElement | null> }) => {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [current, setCurrent] = useState(0);

  const measure = useCallback(() => {
    const root = column.current;
    if (!root) return;
    const found = [...root.querySelectorAll<HTMLElement>(SECTIONS)].map((el) => ({
      el,
      label: sectionLabel(el.querySelector(":scope > h4")),
      danger: el.classList.contains("LogActions__danger"),
    }));
    const next = found.filter((e) => e.label);
    setEntries((prev) => (sameEntries(prev, next) ? prev : next));
    const atBottom = root.scrollTop + root.clientHeight >= root.scrollHeight - 2;
    setCurrent(
      Math.max(
        0,
        currentSectionIndex(
          // The column is positioned, so offsetTop is from its top.
          next.map((e) => e.el.offsetTop),
          root.scrollTop,
          atBottom,
        ),
      ),
    );
  }, [column]);

  useEffect(() => {
    const root = column.current;
    if (!root) return;
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    // First look once the column has laid out, then on every scroll and change.
    onScroll();
    root.addEventListener("scroll", onScroll, { passive: true });
    // Sections appear as their data loads (split costs, sublogs) and grow (people).
    const observer = new MutationObserver(onScroll);
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    return () => {
      cancelAnimationFrame(frame);
      root.removeEventListener("scroll", onScroll);
      observer.disconnect();
    };
  }, [column, measure]);

  const go = (entry: Entry) => {
    const root = column.current;
    if (!root) return;
    const smooth = !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    root.scrollTo({
      top: entry.el.offsetTop,
      behavior: smooth ? "smooth" : "auto",
    });
  };

  if (entries.length < 2) return null;
  return (
    <nav className="LogActions__nav" aria-label="sections">
      <ul>
        {entries.map((entry, i) => (
          <li key={i} className={cx({ LogActions__navDanger: entry.danger })}>
            <button
              type="button"
              className={cx("LogActions__navItem", { "LogActions__navItem--on": i === current })}
              aria-current={i === current ? "true" : undefined}
              onClick={() => go(entry)}
            >
              {entry.label}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
};

export default ManageNav;
