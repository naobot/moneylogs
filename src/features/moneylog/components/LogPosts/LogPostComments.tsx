import cx from "classnames";
import { LoadingDots } from "@/components/LoadingDots";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Markdown from "@/components/Markdown";

import { useCurrentUser } from "@/contexts";
import { Comment } from "@/types/user";

import { useLogPostQuery } from "@/hooks/useLogPostQuery";
import { track } from "@/utils/analytics";

import Button from "@/components/Button";
import TextArea from "@/components/TextArea";
import { markdownColorMode, useTheme } from "@/utils/theme";
import MemberAvatarLink from "@/features/profile/MemberAvatarLink";
import { useMemberProfile } from "./memberNames";
import { reportError } from "@/utils/reportError";
import { useDateFormat } from "@/utils/dateFormat";
import { inZone } from "@/utils/timezone";
import { scrollWithinPane, slideTo } from "./scrollPostToTop";
import { useCommentsAside } from "./commentsAside";
import Menu, { MenuItem } from "@/components/Menu";
import { useBlocks } from "@/features/moderation/useBlocks";
import HiddenByBlock from "@/features/moderation/HiddenByBlock";
import ReportModal from "@/features/moderation/ReportModal";
import BlockConfirmModal from "@/features/moderation/BlockConfirmModal";
import { nativePlatform } from "@/platform";

/** Comments are short: the box says so near the limit. */
const COMMENT_MAX_LENGTH = 400;

/**
 * The Android app turns off the web view's spell-check in the reply box. Tapping an
 * underlined word opens Android's own suggestions popup, and the next key press closes
 * it and the keyboard with it instead of typing. The keyboard still autocorrects.
 */
const replySpellCheck = () => nativePlatform() !== "android";

type LogPostCommentsProps = {
  currentLogAuthorId: string;
  postId: string;
  comments: Comment[];
  isLoadingComments?: boolean;
  isSuccessComments?: boolean;
  refreshComments?: (postId: string) => Promise<void>;
  isReadOnly: boolean;
  // Ongoing log, but the viewer can't comment (signed out, or signed in but not a member).
  isSpectator?: boolean;
  /** A comment to scroll to instead of the reply box, from a notification link. */
  focusCommentId?: string;
};

/**
 * A post's comments (2026-11 audit, S4): speech bubbles, each spoken by its commenter's
 * avatar through the bubble's square tail, with the name and time on top. In the
 * comments column (medium, wide) they stack; in the phone panel they run sideways, each
 * one as tall as the panel allows, opening on the latest. The reply box (dashed: you
 * type here) and Send come last. The post's author's own comments invert, so their
 * replies stand out in the thread.
 */
const LogPostComments = ({
  currentLogAuthorId,
  postId,
  comments,
  isLoadingComments,
  isSuccessComments,
  refreshComments,
  isReadOnly = false,
  isSpectator = false,
  focusCommentId,
}: LogPostCommentsProps) => {
  const theme = useTheme();
  const [newCommentContent, newCommentContentSet] = useState("");
  const { user } = useCurrentUser();

  const commentRefs = useRef<Map<string, HTMLElement>>(new Map());
  const threadRef = useRef<HTMLDivElement>(null);

  const { addComment } = useLogPostQuery();
  // Phones (no comments column): the thread is in the short slide-up panel, so the
  // reply box starts at one line and leaves the room to the comments.
  const inPanel = !useCommentsAside();

  const handleAddComment = async () => {
    const userId = user?.userId;
    if (!refreshComments || !newCommentContent.trim() || !userId) return;

    try {
      await addComment.mutate({
        logPostId: postId,
        userId,
        content: newCommentContent,
      });

      refreshComments(postId);

      track("add_comment");

      newCommentContentSet("");
    } catch (err) {
      reportError(err, { feature: "log_post", action: "add_comment" });
    }
  };

  useEffect(() => {
    commentRefs.current = new Map();
  }, [postId]);

  // A linked comment is scrolled to once, the first time it has rendered. After that
  // (or with no link) the thread goes to the reply box, so the newest comments show.
  const pendingFocus = useRef(focusCommentId);
  useEffect(() => {
    pendingFocus.current = focusCommentId;
  }, [focusCommentId]);

  useLayoutEffect(() => {
    if (!isSuccessComments) return;
    const linked = pendingFocus.current ? commentRefs.current.get(pendingFocus.current) : undefined;
    if (linked) pendingFocus.current = undefined;
    // Phones: the thread runs sideways in the panel, so go to the linked comment or the
    // latest one along it. Wider: it's a column; bring the comment or the reply box up.
    const thread = threadRef.current;
    if (thread && getComputedStyle(thread).flexDirection === "row") {
      const left = linked ? linked.offsetLeft - thread.offsetLeft : thread.scrollWidth;
      // Slide there where you can see it, once the panel has risen: the strip moving from
      // the first comment to the latest says there are more to swipe back through.
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
        thread.scrollTo?.({ left });
        return;
      }
      let cancel: (() => void) | undefined;
      const wait = setTimeout(() => (cancel = slideTo(thread, left)), 350);
      return () => {
        clearTimeout(wait);
        cancel?.();
      };
    }
    if (linked) {
      scrollWithinPane(linked, "center");
      return;
    }
    const reply = commentRefs.current.get("newComment");
    if (reply) scrollWithinPane(reply, "end");
  }, [postId, comments, isSuccessComments]);

  const setRef = (id: string) => (el: HTMLElement | null) => {
    if (el) commentRefs.current.set(id, el);
    else commentRefs.current.delete(id);
  };

  return (
    <div className="LogPostComments__wrapper">
      <div className="LogPostComments__thread" ref={threadRef}>
        {isLoadingComments && <LoadingDots />}
        {!isLoadingComments &&
          isSuccessComments &&
          comments?.map((comment) => (
            <CommentBubble
              key={comment.id}
              elRef={setRef(comment.id)}
              postId={postId}
              comment={comment}
              isAuthors={comment?.authorId?.id === currentLogAuthorId}
              colorMode={markdownColorMode(theme, comment?.authorId?.id === currentLogAuthorId)}
            />
          ))}
      </div>
      {!isReadOnly && isSpectator && (
        <p className="LogPostComments__notice LogPostComments__item--notice">
          {user ? "Only members can comment." : "Only members can comment. Sign in if you're one."}
        </p>
      )}
      {!isReadOnly && !isSpectator && (
        <form
          className="LogPostComments__compose"
          ref={setRef("newComment")}
          onSubmit={(e) => {
            e.preventDefault();
            void handleAddComment();
          }}
        >
          {addComment?.isLoading ? (
            <LoadingDots />
          ) : (
            <TextArea
              className="LogPostComments__field"
              label="add a comment"
              placeholder="add a comment"
              value={newCommentContent}
              onChange={(e) => newCommentContentSet(e.target.value)}
              maxLength={COMMENT_MAX_LENGTH}
              spellCheck={replySpellCheck()}
              counter="near-limit"
              markdown={!inPanel}
              minRows={inPanel ? 1 : undefined}
              maxRows={inPanel ? 3 : undefined}
            />
          )}
          <Button
            className="LogPostComments__send"
            text="Send"
            onClick={() => void handleAddComment()}
            disabled={!newCommentContent.trim() || addComment?.isLoading}
          />
        </form>
      )}
    </div>
  );
};

type CommentBubbleProps = {
  postId: string;
  comment: Comment;
  /** Written by the post's author: the bubble inverts. */
  isAuthors: boolean;
  colorMode: "light" | "dark";
  elRef?: (el: HTMLElement | null) => void;
};

/**
 * One comment: the commenter's avatar speaking a bubble with their name and time, and a
 * ⋯ to report it or block them when it's someone else's.
 */
const CommentBubble = ({ postId, comment, isAuthors, colorMode, elRef }: CommentBubbleProps) => {
  const { user } = useCurrentUser();
  const blocks = useBlocks();
  const [moderating, setModerating] = useState<"report" | "block" | null>(null);
  const authorId = comment.authorId?.id;
  const canModerate = !!user?.id && !!authorId && user.id !== authorId;
  const authorBlocked = blocks.has(authorId);
  const { formatTime } = useDateFormat();
  const profile = useMemberProfile(comment.authorId?.id);
  const name = comment.authorName ?? profile?.displayName;
  const at = comment.createdAt?.seconds
    ? formatTime(inZone(comment.createdAt.seconds * 1000, user?.timezone))
    : null;

  const bubble = (
    <article
      ref={elRef}
      className={cx("LogPostComments__item", { "LogPostComments__item--highlight": isAuthors })}
      aria-label={name ? `${name}'s comment` : "comment"}
    >
      <div className="LogPostComments__speaker">
        <MemberAvatarLink userDocId={comment.authorId?.id} name={comment.authorName} />
      </div>
      <div className="LogPostComments__bubble">
        <div className="LogPostComments__meta">
          <span>
            <strong className="keep-case">{name}</strong>
            {at && <span className="LogPostComments__time"> · {at}</span>}
          </span>
          {canModerate && (
            <Menu
              aria-label="Comment actions"
              align="end"
              trigger={(trigger) => (
                <button
                  type="button"
                  {...trigger}
                  className={cx(trigger.className, "LogPostComments__more")}
                  aria-label="comment actions"
                  title="comment actions"
                >
                  ⋯
                </button>
              )}
            >
              <MenuItem icon="warning" onSelect={() => setModerating("report")}>
                report comment
              </MenuItem>
              {!authorBlocked && (
                <MenuItem onSelect={() => setModerating("block")}>block this person</MenuItem>
              )}
            </Menu>
          )}
        </div>
        <div className="LogPostComments__item__body" data-color-mode={colorMode}>
          <Markdown source={comment.content} />
        </div>
      </div>
      {moderating === "report" && (
        <ReportModal
          target={{ targetType: "comment", targetId: postId, commentId: comment.id }}
          onClose={() => setModerating(null)}
          onBlock={authorBlocked ? undefined : () => setModerating("block")}
        />
      )}
      {moderating === "block" && authorId && (
        <BlockConfirmModal
          userDocId={authorId}
          name={name ?? "this person"}
          onClose={() => setModerating(null)}
        />
      )}
    </article>
  );

  return authorBlocked && canModerate ? (
    <HiddenByBlock what="comment">{bubble}</HiddenByBlock>
  ) : (
    bubble
  );
};

export default LogPostComments;
