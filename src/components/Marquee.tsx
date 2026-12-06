import { CSSProperties, useEffect, useRef, useState } from "react";

import cx from "classnames";

import "./Marquee.scss";

/** Scroll speed, and the rest at each end, so a long name reads at about reading pace. */
const PX_PER_SECOND = 40;
const PAUSE_SECONDS = 1.2;

/**
 * One line of user-named text (a category, a member) that ellipsises when it doesn't fit
 * and, on hover or keyboard focus, slides across to show the rest, then back. `host` is a
 * selector for the element whose hover starts it (e.g. the whole row); by default, the
 * text itself. Under reduced motion it doesn't move: the full name goes in a tooltip.
 */
export const Marquee = ({
  children,
  className,
  host,
}: {
  children: string;
  className?: string;
  host?: string;
}) => {
  const ref = useRef<HTMLSpanElement>(null);
  // How far the text overflows, in px, while it's being shown; 0 at rest.
  const [shift, setShift] = useState(0);
  const [title, setTitle] = useState<string | undefined>();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const target: HTMLElement = (host && el.closest<HTMLElement>(host)) || el;

    const start = () => {
      const overflow = el.scrollWidth - el.clientWidth;
      if (overflow <= 1) return;
      const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      if (still) setTitle(el.textContent ?? undefined);
      else setShift(overflow);
    };
    const stop = () => setShift(0);
    const onFocusOut = (e: FocusEvent) => {
      if (!target.contains(e.relatedTarget as Node | null)) stop();
    };

    target.addEventListener("mouseenter", start);
    target.addEventListener("mouseleave", stop);
    target.addEventListener("focusin", start);
    target.addEventListener("focusout", onFocusOut);
    return () => {
      target.removeEventListener("mouseenter", start);
      target.removeEventListener("mouseleave", stop);
      target.removeEventListener("focusin", start);
      target.removeEventListener("focusout", onFocusOut);
    };
  }, [host]);

  const seconds = shift / PX_PER_SECOND + PAUSE_SECONDS;
  return (
    <span
      ref={ref}
      className={cx("Marquee", className, { "Marquee--running": shift > 0 })}
      title={title}
      style={
        shift > 0
          ? ({
              "--marquee-shift": `${-shift}px`,
              "--marquee-duration": `${seconds.toFixed(2)}s`,
            } as CSSProperties)
          : undefined
      }
    >
      <span className="Marquee__text">{children}</span>
    </span>
  );
};

export default Marquee;
