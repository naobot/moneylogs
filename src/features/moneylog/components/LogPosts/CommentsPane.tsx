import { ReactNode, useEffect, useRef } from "react";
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
 * between the two, so you can read it while you read its comments. The comments run
 * sideways in the panel; tapping the scrim, × or Escape closes it.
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

  return (
    <>
      <div className="CommentsSheet__scrim" aria-hidden="true" onClick={onClose} />
      <section className="CommentsSheet" role="dialog" aria-label="Comments">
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
