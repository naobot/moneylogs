import { ReactNode } from "react";
import { createPortal } from "react-dom";

import Modal from "@/components/Modal";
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
 * Where a post's comments open (2026-11 audit, S4). Phones: a bottom sheet with the black
 * header ("comments · 2") over the scrim. Medium and wide: the right-hand column beside
 * the feed, no heading, lined up with the open post (which scrolls to the top of its
 * pane), so reading on never hides the post.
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
    <Modal isOpen onClose={onClose} className="CommentsSheet">
      <Modal.Header
        title={`comments · ${(post.commentCount ?? 0).toLocaleString()}`}
        showCloseButton
      />
      <Modal.Body className="CommentsSheet__body">{children}</Modal.Body>
    </Modal>
  );
};

export default CommentsPane;
