import { ReactNode, useEffect, useLayoutEffect, useRef } from "react";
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
 * panel; tapping the scrim, × or Escape closes it.
 *
 * Medium and wide: the right-hand column beside the feed, no heading, lined up with the
 * open post (which scrolls to the top of its pane).
 */
export const CommentsPane = ({ post, onClose, children }: CommentsPaneProps) => {
  const aside = useCommentsAside();
  if (!post) return null;

  if (aside) {
    return createPortal(
      <section className="CommentsPane" aria-label="Comments">
        {children}
      </section>,
      aside,
    );
  }

  return (
    <CommentsSheet count={post.commentCount ?? 0} onClose={onClose}>
      {children}
    </CommentsSheet>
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
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onCloseRef.current();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // While it's open, the page's header (the app's nav, the log's title bar and toggle)
  // slides up out of view, so the post scrolled to the top of the feed sits at the top
  // of the screen with the most room above the panel. It comes back on close.
  const sheetRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const feed = sheetRef.current?.closest<HTMLElement>(".Group__main");
    const page = feed?.closest<HTMLElement>(".Container");
    if (!feed || !page) return;
    // Up to the safe area: the post stops just under a notch, not behind it.
    const safeTop = parseFloat(getComputedStyle(page).paddingTop) || 0;
    const lift = feed.getBoundingClientRect().top - page.getBoundingClientRect().top - safeTop;
    page.style.setProperty("--header-lift", `${Math.max(0, lift)}px`);
    page.classList.add("Container--lifted");
    // The feed holds still meanwhile: only the open post's own text scrolls, so a drag
    // or a wheel can't carry you off to other entries.
    feed.classList.add("Group__main--held");
    return () => {
      page.classList.remove("Container--lifted");
      page.style.removeProperty("--header-lift");
      feed.classList.remove("Group__main--held");
    };
  }, []);

  return (
    <>
      <div className="CommentsSheet__scrim" aria-hidden="true" onClick={onClose} />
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
