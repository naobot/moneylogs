import { RefObject, useLayoutEffect, useRef } from "react";

/** How near the bottom (px) still counts as reading the latest. */
export const NEAR_BOTTOM_PX = 48;

/** Whether a scroller is showing its end, give or take `slack` px. */
export const isNearBottom = (
  el: Pick<HTMLElement, "scrollHeight" | "scrollTop" | "clientHeight">,
  slack = NEAR_BOTTOM_PX,
) => el.scrollHeight - el.scrollTop - el.clientHeight <= slack;

/**
 * Keeps a chat scroller at its newest line: at the bottom when it first has content, and
 * again whenever `latestKey` changes (a new last message) or its size does, if you were
 * reading the bottom already or `force` says the new one is yours. Scrolled up to read,
 * you stay put.
 */
export const useStickToBottom = (
  ref: RefObject<HTMLElement | null>,
  latestKey: string | undefined,
  force = false,
) => {
  // Whether the reader was at the bottom before the latest render moved things.
  const atBottom = useRef(true);
  const seen = useRef<string | undefined>(undefined);
  // The scroller only exists once there's something in it; listen from then on.
  const hasContent = latestKey !== undefined;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onScroll = () => {
      atBottom.current = isNearBottom(el);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    // The talk grows or shrinks without a new message too (a photo loading, the text
    // size changing, the window turning): stay at the end if that's where you were.
    const resized =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(() => {
            if (atBottom.current) el.scrollTop = el.scrollHeight;
          });
    resized?.observe(el);
    if (el.firstElementChild) resized?.observe(el.firstElementChild);
    return () => {
      el.removeEventListener("scroll", onScroll);
      resized?.disconnect();
    };
  }, [ref, hasContent]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || latestKey === undefined || latestKey === seen.current) return;
    const first = seen.current === undefined;
    seen.current = latestKey;
    if (first || force || atBottom.current) {
      el.scrollTop = el.scrollHeight;
      atBottom.current = true;
    }
  }, [ref, latestKey, force]);
};
