import cx from "classnames";
import { LoadingDots } from "@/components/LoadingDots";
import { ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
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
import { fieldSpellCheck } from "@/platform";
import Icon from "@/components/Icon";
import { growFrom, popTop, useOverflows } from "./commentPop";

/** Comments are short: the box says so near the limit. */
const COMMENT_MAX_LENGTH = 400;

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
              spellCheck={fieldSpellCheck()}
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

/** How long a mouse rests on a clipped comment before it pops open. */
const HOVER_POP_DELAY = 150;

/**
 * One comment: the commenter's avatar speaking a bubble with their name and time, and a
 * ⋯ to report it or block them when it's someone else's.
 *
 * In the phone panel every bubble is the panel's height, so a long comment is cut off:
 * it shows a caret at its foot instead of scrolling. Resting the mouse on it, or tapping
 * it (or the caret), pops it open to its full height over a dimmed screen, from where it
 * sits; moving off it, tapping the dimmed part, the caret again or Escape puts it back.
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

  const itemRef = useRef<HTMLElement | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const expandRef = useRef<HTMLButtonElement>(null);
  const clipped = useOverflows(bodyRef);
  // Where the comment sat when it popped open, and whether it was opened from the keyboard
  // (focus goes into it, and back to the caret when it closes).
  const [popped, poppedSet] = useState<{ rect: DOMRect; keyboard: boolean } | null>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(hoverTimer.current), []);

  const setItemRef = (el: HTMLElement | null) => {
    itemRef.current = el;
    elRef?.(el);
  };
  const pop = (keyboard = false) => {
    const el = itemRef.current;
    if (el) poppedSet({ rect: el.getBoundingClientRect(), keyboard });
  };
  const unpop = () => {
    if (popped?.keyboard) expandRef.current?.focus({ preventScroll: true });
    poppedSet(null);
  };

  const item = (inPlace: boolean) => (
    <article
      ref={inPlace ? setItemRef : undefined}
      className={cx("LogPostComments__item", {
        "LogPostComments__item--highlight": isAuthors,
        "LogPostComments__item--clipped": inPlace && clipped,
        "LogPostComments__item--popped": !inPlace,
        // The popped-open copy stands in for it meanwhile.
        "LogPostComments__item--behind": inPlace && !!popped,
      })}
      aria-label={name ? `${name}'s comment` : "comment"}
      onPointerEnter={
        inPlace && clipped
          ? (e) => {
              if (e.pointerType !== "mouse") return;
              clearTimeout(hoverTimer.current);
              hoverTimer.current = setTimeout(() => pop(), HOVER_POP_DELAY);
            }
          : undefined
      }
      onPointerLeave={inPlace ? () => clearTimeout(hoverTimer.current) : undefined}
    >
      <div className="LogPostComments__speaker">
        <MemberAvatarLink userDocId={comment.authorId?.id} name={comment.authorName} />
      </div>
      <div
        className="LogPostComments__bubble"
        onClick={
          inPlace && clipped
            ? (e) => {
                // A tap anywhere on a cut-off comment opens it; its links and buttons
                // keep their own taps.
                if ((e.target as Element).closest("a, button")) return;
                pop();
              }
            : undefined
        }
      >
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
        <div
          className="LogPostComments__item__body"
          data-color-mode={colorMode}
          ref={inPlace ? bodyRef : undefined}
        >
          <Markdown source={comment.content} />
        </div>
        {(!inPlace || clipped) && (
          <button
            type="button"
            ref={inPlace ? expandRef : undefined}
            className={cx("LogPostComments__expand", {
              "LogPostComments__expand--less": !inPlace,
            })}
            aria-label={inPlace ? "show the whole comment" : "show less"}
            title={inPlace ? "show the whole comment" : "show less"}
            aria-expanded={!inPlace}
            // Opened from the keyboard (a click with no pointer), focus follows it.
            onClick={inPlace ? (e) => pop(e.detail === 0) : unpop}
          >
            <Icon type="caret" size={20} fill={isAuthors ? "white" : undefined} />
          </button>
        )}
      </div>
    </article>
  );

  const bubble = item(true);

  return (
    <>
      {authorBlocked && canModerate ? (
        <HiddenByBlock what="comment">{bubble}</HiddenByBlock>
      ) : (
        bubble
      )}
      {popped && (
        <PoppedComment from={popped.rect} focus={popped.keyboard} onClose={unpop}>
          {item(false)}
        </PoppedComment>
      )}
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
    </>
  );
};

/**
 * A cut-off comment popped open: the same comment at its full height, over a scrim that
 * dims everything else (the post and the panel too). It opens out of where it sat, its
 * bubble growing up only as far as it must to fit on screen, while the avatar and the
 * bubble's tail stay where they were. The mouse moving onto the scrim, a tap on
 * it, or Escape closes it (Escape closes only this, not the comments under it).
 */
const PoppedComment = ({
  from,
  focus,
  onClose,
  children,
}: {
  from: DOMRect;
  focus: boolean;
  onClose: () => void;
  children: ReactNode;
}) => {
  const frameRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const height = frame.offsetHeight;
    const top = popTop(from.top, height, window.innerHeight);
    frame.style.top = `${top}px`;
    // The bubble grows up from where it was; the avatar and the tail stay put.
    frame.style.setProperty("--pop-shift", `${from.top - top}px`);
    if (focus) frame.querySelector<HTMLElement>(".LogPostComments__expand")?.focus();
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    frame.animate?.(
      [{ clipPath: growFrom(from.top - top, from.height, height) }, { clipPath: "inset(0)" }],
      { duration: 160, easing: "ease-out" },
    );
  }, [from, focus]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onCloseRef.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  return createPortal(
    <>
      <div
        className="CommentPop__scrim"
        aria-hidden="true"
        onClick={onClose}
        // Hovering away: the mouse has left the comment for the dimmed part.
        onPointerMove={(e) => e.pointerType === "mouse" && onClose()}
      />
      <div
        ref={frameRef}
        className="CommentPop"
        style={{ top: from.top, left: from.left, width: from.width }}
      >
        {children}
      </div>
    </>,
    document.body,
  );
};

export default LogPostComments;
