import { ReactNode, useEffect, useRef } from "react";
import { Link, useLocation } from "react-router-dom";
import cx from "classnames";

import { track } from "@/utils/analytics";
import { resolveSection } from "./sections";
import "./SettingsLayout.scss";

export type SettingsSection = {
  /** Stable id, and the `#hash` that opens it. */
  id: string;
  title: string;
  /** Short muted hint under the title in the nav, e.g. "3 unlocked". */
  summary?: ReactNode;
  content: ReactNode;
};

/**
 * Section headings in a nav on the left, the chosen section on the right (2026-11 audit,
 * S6: phones list the sections as 58px rows on 1px rules, title over a hint, › at the end;
 * wider, the nav is one 2px stack with the open section inverted). The URL hash
 * picks the section, so /me#logs links, back and forward all just work.
 *
 * Phones have room for one column: /me shows the list of sections, /me#x shows only that
 * section with a way back to the list (done in CSS via `SettingsLayout--section`).
 *
 * Every section stays mounted and inactive ones are hidden, so switching away doesn't
 * drop half-typed input (as the old drawers didn't when closed).
 */
export const SettingsLayout = ({
  sections,
  navFooter,
  navLabel = "settings sections",
  backLabel = "‹ settings",
  idPrefix = "me",
  onOpenSection = (id) => track("open_me_section", { section: id }),
}: {
  sections: SettingsSection[];
  /** Under the section list (sign out). */
  navFooter?: ReactNode;
  /** The nav's aria-label. */
  navLabel?: string;
  /** Phones: the link from a section back to the list. */
  backLabel?: string;
  /** Prefixes the sections' element ids (`me-logs`). */
  idPrefix?: string;
  /** A section was opened from the nav (/me counts it; pass a no-op to count nothing). */
  onOpenSection?: (id: string) => void;
}) => {
  const { hash, key, pathname } = useLocation();
  const ids = sections.map((s) => s.id);
  const { id: activeId, explicit } = resolveSection(hash, ids);
  const headRef = useRef<HTMLDivElement>(null);

  // On each navigation to a section, bring its heading into view if it's scrolled off
  // (a no-op when it's already visible, so the page doesn't jump on desktop).
  useEffect(() => {
    if (!explicit) return;
    headRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [activeId, explicit, key]);

  const active = sections.find((s) => s.id === activeId);

  return (
    <div className={cx("SettingsLayout", { "SettingsLayout--section": explicit })}>
      <nav className="SettingsLayout__nav" aria-label={navLabel}>
        <ul>
          {sections.map((s) => {
            const isActive = s.id === activeId;
            return (
              <li key={s.id}>
                <Link
                  to={{ hash: s.id }}
                  className={cx("SettingsLayout__navItem", {
                    "SettingsLayout__navItem--active": isActive,
                  })}
                  aria-current={isActive ? "page" : undefined}
                  onClick={() => {
                    if (!isActive) onOpenSection(s.id);
                  }}
                >
                  <span className="SettingsLayout__navText">
                    <span className="SettingsLayout__navTitle">{s.title}</span>
                    {s.summary !== undefined && (
                      <span className="SettingsLayout__navHint">{s.summary}</span>
                    )}
                  </span>
                  <span className="SettingsLayout__navMore" aria-hidden="true">
                    ›
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
        {navFooter && <div className="SettingsLayout__navFooter">{navFooter}</div>}
      </nav>

      <div className="SettingsLayout__pane">
        <div className="SettingsLayout__paneHead" ref={headRef}>
          <Link to={{ pathname }} className="SettingsLayout__back">
            {backLabel}
          </Link>
          {active && (
            <h2 id={`${idPrefix}-${active.id}-title`} className="SettingsLayout__title">
              {active.title}
            </h2>
          )}
        </div>
        {sections.map((s) => (
          <section
            key={s.id}
            id={`${idPrefix}-${s.id}`}
            className="SettingsLayout__body"
            aria-labelledby={`${idPrefix}-${s.id}-title`}
            hidden={s.id !== activeId}
          >
            {s.content}
          </section>
        ))}
      </div>
    </div>
  );
};

export default SettingsLayout;
