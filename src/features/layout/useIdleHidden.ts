import { useCallback, useEffect, useRef, useState } from "react";

/** How long nothing has to happen before the footer tucks itself away. */
export const FOOTER_IDLE_MS = 3000;

/**
 * Scrolls this soon after hiding are the page settling into the room the footer gave
 * back (a scroller at its bottom gets clamped), not someone scrolling: ignored, or the
 * footer would come straight back.
 */
export const SETTLE_MS = 500;

/**
 * Hidden after `delay` ms without activity; shown again on a scroll (any scroller: the
 * pages scroll their own bodies, so it listens in the capture phase), a wheel or swipe
 * (pages too short to scroll), or a key. While the pointer or focus is inside the
 * element (`hold`), it stays.
 */
export const useIdleHidden = (delay = FOOTER_IDLE_MS) => {
  const [hidden, setHidden] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const settling = useRef(false);
  const settleTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const holding = useRef({ pointer: false, focus: false });

  const arm = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (holding.current.pointer || holding.current.focus) return;
      settling.current = true;
      clearTimeout(settleTimer.current);
      settleTimer.current = setTimeout(() => (settling.current = false), SETTLE_MS);
      setHidden(true);
    }, delay);
  }, [delay]);

  const wake = useCallback(() => {
    setHidden(false);
    arm();
  }, [arm]);

  useEffect(() => {
    const onScroll = () => {
      if (settling.current) return;
      wake();
    };
    const opts = { capture: true, passive: true } as const;
    document.addEventListener("scroll", onScroll, opts);
    document.addEventListener("wheel", wake, opts);
    document.addEventListener("touchmove", wake, opts);
    document.addEventListener("keydown", wake, opts);
    arm();
    return () => {
      clearTimeout(timer.current);
      clearTimeout(settleTimer.current);
      document.removeEventListener("scroll", onScroll, opts);
      document.removeEventListener("wheel", wake, opts);
      document.removeEventListener("touchmove", wake, opts);
      document.removeEventListener("keydown", wake, opts);
    };
  }, [arm, wake]);

  const hold = (kind: "pointer" | "focus", on: boolean) => {
    holding.current[kind] = on;
    if (on) setHidden(false);
    else arm();
  };

  return {
    hidden,
    holdProps: {
      onPointerEnter: () => hold("pointer", true),
      onPointerLeave: () => hold("pointer", false),
      onFocus: () => hold("focus", true),
      onBlur: () => hold("focus", false),
    },
  };
};
