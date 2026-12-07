import { ReactNode, RefObject, useEffect, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";

import { LogPost } from "@/types/user";
import { useCommentsAside } from "./commentsAside";

type CommentsPaneProps = {
  /** The post whose comments are open; nothing shows without one. */
  post: LogPost | null;
  onClose: () => void;
  /** The thread (LogPostComments). */
  children: ReactNode;
};

/**
 * Where a post's comments open (2026-11 audit, S4).
 *
 * Phones: a panel that slides up from the bottom, "comments · 2" in its black bar, over
 * a scrim that dims the feed but not the post: the open post (Post--selected) sits
 * between the two, so you can read it while you read its comments. The header slides
 * away so that post can reach the top of the screen. The comments run sideways in the
 * panel.
 *
 * Medium and wide: the right-hand column beside the feed, no heading, lined up with the
 * open post (which scrolls to the top of its pane). A scrim dims the rest of the page:
 * the sidebar, the header and the other posts; only the open post and its column stay lit.
 *
 * Either way the feed holds still while they're open, so you can't scroll off to other
 * entries, and tapping the dimmed part, × or Escape closes them.
 */
export const CommentsPane = ({ post, onClose, children }: CommentsPaneProps) => {
  const aside = useCommentsAside();
  if (!post) return null;

  if (aside) {
    return (
      <CommentsColumn aside={aside} onClose={onClose}>
        {children}
      </CommentsColumn>
    );
  }

  return (
    <CommentsSheet count={post.commentCount ?? 0} onClose={onClose}>
      {children}
    </CommentsSheet>
  );
};

/** Escape closes the comments, wherever they are. */
const useCloseOnEscape = (onClose: () => void) => {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onCloseRef.current();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
};

/**
 * The feed (the social log's .Group__main, found from `inFeed`) holds still while the
 * comments are open: only the open post's own text scrolls (scrollTo still moves the
 * feed), so a drag or a wheel can't carry you off to other entries. `--feed-room` is the
 * height the open post has to fit in, on medium and wide.
 */
const useHoldFeed = (inFeed: RefObject<HTMLElement | null>) => {
  useLayoutEffect(() => {
    const feed = inFeed.current?.closest<HTMLElement>(".Group__main");
    if (!feed) return;
    const measure = () => {
      const padding = parseFloat(getComputedStyle(feed).paddingBottom) || 0;
      feed.style.setProperty("--feed-room", `${feed.clientHeight - padding}px`);
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(feed);
    feed.classList.add("Group__main--held");
    return () => {
      observer?.disconnect();
      feed.classList.remove("Group__main--held");
      feed.style.removeProperty("--feed-room");
    };
  }, [inFeed]);
};

/**
 * Medium and wide: the thread is portalled into the right-hand column, which is lifted
 * above the scrim with the open post. The scrim stays in the feed's tree (so the feed
 * can be found from it).
 */
const CommentsColumn = ({
  aside,
  onClose,
  children,
}: {
  aside: HTMLElement;
  onClose: () => void;
  children: ReactNode;
}) => {
  useCloseOnEscape(onClose);
  const scrimRef = useRef<HTMLDivElement>(null);
  useHoldFeed(scrimRef);

  return (
    <>
      <div ref={scrimRef} className="CommentsScrim" aria-hidden="true" onClick={onClose} />
      {createPortal(
        <section className="CommentsPane" aria-label="Comments">
          {children}
        </section>,
        aside,
      )}
    </>
  );
};

/**
 * The phone panel. Rendered in the feed's own tree (not a portal like Modal), so the
 * open post can be lifted above its scrim: scrim, then the post, then the panel.
 */
const CommentsSheet = ({
  count,
  onClose,
  children,
}: {
  count: number;
  onClose: () => void;
  children: ReactNode;
}) => {
  useCloseOnEscape(onClose);
  const sheetRef = useRef<HTMLElement>(null);
  useHoldFeed(sheetRef);

  // While it's open, the page's header (the app's nav, the log's title bar and toggle)
  // slides up out of view, so the post scrolled to the top of the feed sits at the top
  // of the screen with the most room above the panel. It comes back on close.
  useLayoutEffect(() => {
    const feed = sheetRef.current?.closest<HTMLElement>(".Group__main");
    const page = feed?.closest<HTMLElement>(".Container");
    if (!feed || !page) return;
    // Up to the safe area: the post stops just under a notch, not behind it.
    const safeTop = parseFloat(getComputedStyle(page).paddingTop) || 0;
    const lift = feed.getBoundingClientRect().top - page.getBoundingClientRect().top - safeTop;
    page.style.setProperty("--header-lift", `${Math.max(0, lift)}px`);
    page.classList.add("Container--lifted");
    return () => {
      page.classList.remove("Container--lifted");
      page.style.removeProperty("--header-lift");
    };
  }, []);

  return (
    <>
      <div className="CommentsScrim" aria-hidden="true" onClick={onClose} />
      <section ref={sheetRef} className="CommentsSheet" role="dialog" aria-label="Comments">
        <header className="CommentsSheet__header">
          <h2 className="CommentsSheet__title">comments · {count.toLocaleString()}</h2>
          <button
            type="button"
            className="CommentsSheet__close"
            aria-label="Close comments"
            onClick={onClose}
          >
            ×
          </button>
        </header>
        <div className="CommentsSheet__body">{children}</div>
      </section>
    </>
  );
};

export default CommentsPane;
