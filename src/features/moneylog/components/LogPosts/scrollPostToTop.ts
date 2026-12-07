/** The nearest ancestor that scrolls vertically: the social log's column, or a window. */
export const scrollParent = (el: HTMLElement): HTMLElement | null => {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const overflow = getComputedStyle(p).overflowY;
    if (overflow === "auto" || overflow === "scroll") return p;
    // The feed held still while a post's comments are open: it still scrolls by script.
    if (p.classList.contains("Group__main--held")) return p;
  }
  return null;
};

/**
 * Bring a post to the top of the column it scrolls in: the post whose comments just
 * opened lines up with them in the column beside it (S4), and a linked post comes into
 * view. After a beat, so a post that just grew (selected) has its final size.
 */
export const scrollPostToTop = (post: HTMLElement | null) => {
  setTimeout(() => {
    if (!post) return;
    const column = scrollParent(post);
    if (!column) return;
    const top =
      column.scrollTop + post.getBoundingClientRect().top - column.getBoundingClientRect().top;
    // On a phone (the page lifted for the comments panel) it's set straight, not
    // smooth-scrolled: the header sliding away is the motion there.
    if (column.closest(".Container--lifted")) column.scrollTop = top;
    else column.scrollTo({ top, behavior: "smooth" });
  }, 100);
};

/**
 * Bring an element into view inside the pane it scrolls in (a comments sheet's body, the
 * comments column), and nothing else: scrollIntoView would scroll every ancestor, the
 * page included. `end` lines its bottom up with the pane's (the reply box, last).
 */
export const scrollWithinPane = (el: HTMLElement, block: "center" | "end") => {
  const pane = scrollParent(el);
  if (!pane) return;
  const offset = el.getBoundingClientRect().top - pane.getBoundingClientRect().top;
  const room = pane.clientHeight - el.offsetHeight;
  const top = pane.scrollTop + offset - (block === "end" ? room : room / 2);
  pane.scrollTo({ top: Math.max(0, top), behavior: block === "center" ? "smooth" : "auto" });
};

/**
 * Slide a scroller sideways to `left` over `ms`, eased, so the move is seen (a browser's
 * smooth scroll is over too quickly to notice on a short strip). Returns a cancel.
 */
export const slideTo = (el: HTMLElement, left: number, ms = 600): (() => void) => {
  const from = el.scrollLeft;
  const to = Math.min(Math.max(0, left), el.scrollWidth - el.clientWidth);
  // Scroll snapping would pull every in-between frame to the nearest stop: off meanwhile.
  const snap = el.style.scrollSnapType;
  el.style.scrollSnapType = "none";
  const done = () => {
    el.style.scrollSnapType = snap;
  };
  let frame = 0;
  let start: number | undefined;
  const ease = (t: number) => 1 - (1 - t) ** 3;
  const step = (now: number) => {
    start ??= now;
    const t = Math.min(1, (now - start) / ms);
    el.scrollLeft = from + (to - from) * ease(t);
    if (t < 1) frame = requestAnimationFrame(step);
    else done();
  };
  frame = requestAnimationFrame(step);
  return () => {
    cancelAnimationFrame(frame);
    done();
  };
};
