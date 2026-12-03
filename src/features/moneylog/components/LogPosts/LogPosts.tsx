import cx from "classnames";
import { LoadingDots } from "@/components/LoadingDots";
import { Dispatch, memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import dayjs from "dayjs";

import Markdown from "@/components/Markdown";

import { LogPost } from "@/types/user";
import { useCurrentUser } from "@/contexts";

import { useExternalLinkHandler } from "@/hooks/useExternalLinkHandler";
import { useLogPostQuery } from "@/hooks/useLogPostQuery";
import { useUserQuery } from "@/hooks/useUserQuery";
import { UserData } from "@/hooks/useGetUserInfo";
import { track } from "@/utils/analytics";
import { useGetComments } from "@/hooks/useGetLogPostComments";
import { commentsAreUnseen, postHasUnreadComments } from "@/utils/unread";

import Modal from "@/components/Modal";
import Button from "@/components/Button";
import Icon from "@/components/Icon";
import Menu, { MenuItem } from "@/components/Menu";
import SectionLabel from "@/components/SectionLabel";
import LogPostEditor from "./LogPostEditor";
import LogPostComments from "./LogPostComments";
import CommentsPane from "./CommentsPane";
import PostReactions from "./PostReactions";
import { markdownColorMode, useTheme } from "@/utils/theme";
import MemberAvatarLink from "@/features/profile/MemberAvatarLink";
import { useDateFormat } from "@/utils/dateFormat";
import { reportError } from "@/utils/reportError";
import { inZone, postZoneLabel, tzAbbrev } from "@/utils/timezone";
import { scrollPostToTop } from "./scrollPostToTop";
import { postAmounts } from "@/utils/postAmounts";
import { formatTotals } from "@/utils/ledgerEntries";
import { pulledIdsIn } from "@/utils/pullLines";
import StorageImage from "@/components/StorageImage";
import { useBlocks } from "@/features/moderation/useBlocks";
import HiddenByBlock from "@/features/moderation/HiddenByBlock";
import ReportModal from "@/features/moderation/ReportModal";
import BlockConfirmModal from "@/features/moderation/BlockConfirmModal";

type LogPostsProps = {
  user: UserData;
  groupId: string;
  logs: LogPost[];
  isCreateNewEntry: boolean;
  isCreateNewEntrySet: Dispatch<React.SetStateAction<boolean>>;
  isMyLog: boolean;
  isReadOnly: boolean;
  isPostingClosed?: boolean;
  isSpectator?: boolean;
  // Older-post lazy loading: whether more history exists beyond the loaded window,
  // whether an expansion is currently in flight, and how to request the next page.
  hasMore?: boolean;
  isLoadingMore?: boolean;
  onLoadMore?: () => void;
  /** A post (and comment) to scroll to, from a notification link. */
  postFocus?: PostFocus | null;
};

/**
 * A linked post to bring into view. `key` changes each time a link is followed, so
 * following the same link twice still scrolls.
 */
export type PostFocus = { postId: string; commentId?: string; key: number };

/** How long a linked post stays "focused" (so following the same link again re-scrolls). */
export const POST_FOCUS_MS = 2500;

type LogPostProps = {
  user: UserData;
  groupId: string;
  post: LogPost;
  selectedPostId: string | null;
  setSelectedPost: Dispatch<React.SetStateAction<LogPost | null>>;
  setCurrentlyEditingPostId: Dispatch<React.SetStateAction<string | null>>;
  isMyLog: boolean;
  isDigestMode: boolean;
  onOpenComments: (post: LogPost, hasUnreadComments: boolean) => void;
  isReadOnly: boolean;
  isPostingClosed?: boolean;
  isSummaryView?: boolean;
  /** Logged-in non-members watching the log: they can read but not react. */
  isSpectator?: boolean;
  /** The first entry on the page: its hover popovers open below, not off the top. */
  isFirst?: boolean;
  /** Arrived at from a link: scroll to it and frame it briefly. */
  isFocused?: boolean;
};

type DateBanner = {
  isFuture: boolean;
  isToday: boolean;
  text: string;
  total: { [key: string]: number };
  _isBanner: boolean;
};

export { CURRENCIES } from "@/utils/currency";

export const useUserTimezone = (date: string | Date | number, userTimezone?: string) => {
  return inZone(date, userTimezone);
};

// Local alias so usages inside callbacks/memos don't trigger rules-of-hooks
const toTz = useUserTimezone;

const LogPostItemComponent = ({
  user,
  groupId,
  post,
  selectedPostId,
  setSelectedPost,
  setCurrentlyEditingPostId,
  isMyLog = false,
  isDigestMode = false,
  onOpenComments,
  isReadOnly = false,
  isPostingClosed = false,
  isSpectator = false,
  isFirst = false,
  isFocused = false,
}: LogPostProps) => {
  const theme = useTheme();
  const { prefs, formatTime, formatDateTime } = useDateFormat();
  const postRef = useRef<HTMLDivElement>(null);
  const { user: loggedInUser } = useCurrentUser();
  const [isShowDeleteWarning, setIsShowDeleteWarning] = useState(false);
  const [showPinWarning, setShowPinWarning] = useState(false);
  const [moderating, setModerating] = useState<"report" | "block" | null>(null);
  const blocks = useBlocks();

  const isPinned = useMemo(() => {
    return post.id === user?.pinnedPosts?.[groupId]?.pinnedPost;
  }, [user, post]);

  const hasUnreadComments = useMemo(
    () => postHasUnreadComments(post, loggedInUser),
    [post, loggedInUser],
  );

  useEffect(() => {
    if (postRef.current) {
      postRef.current.focus();
    }
  }, []);

  useExternalLinkHandler(postRef, [post]);

  // The time in the poster's own zone (the post's travel override, else theirs), and
  // where they were: the override's place, or their profile's location.
  const postZone = post.timezone ?? user?.timezone;
  const postedAt = post.postDate?.seconds * 1000;
  const postTime = useMemo(() => formatTime(toTz(postedAt, postZone)), [postedAt, postZone, prefs]);
  const place =
    post.timezone && post.timezone !== user?.timezone
      ? postZoneLabel(post.timezone, post.timezonePlace, postedAt)
      : user?.displayLocation;
  const hoverTimeInfo = useMemo(() => {
    const zone = postZone ?? dayjs.tz.guess();
    return `${formatDateTime(toTz(postedAt, zone))} (${tzAbbrev(zone, postedAt)})`;
  }, [postedAt, postZone, prefs]);

  const { deleteLogPost } = useLogPostQuery();
  const { updatePinnedPost } = useUserQuery();

  const handleDeletePost = async (postId: string) => {
    if (!postId) {
      return;
    }

    try {
      await deleteLogPost.mutate({
        logPostId: postId,
      });

      if (selectedPostId === postId) {
        setSelectedPost(null);
      }
    } catch (err) {
      reportError(err, { feature: "log_post", action: "delete_post" });
    }
  };

  const handlePinPost = async (postId: string) => {
    if (!postId) {
      return;
    }

    try {
      await updatePinnedPost.mutate({
        userId: user.id,
        logGroupId: groupId,
        postId: isPinned ? "none" : postId,
      });

      setShowPinWarning(false);
    } catch (err) {
      reportError(err, { feature: "log_post", action: isPinned ? "unpin_post" : "pin_post" });
    }
  };

  const handleOpenComments = () => {
    onOpenComments(post, hasUnreadComments); // Use the passed handler
  };

  useEffect(() => {
    if (selectedPostId === post.id) scrollPostToTop(postRef.current);
  }, [selectedPostId]);

  useEffect(() => {
    if (isFocused) scrollPostToTop(postRef.current);
  }, [isFocused]);

  const canEdit = !isPostingClosed && !isReadOnly && isMyLog;
  // Pinning is about your own log's page, so the digest leaves it out.
  const canPin = canEdit && !isDigestMode;
  const showPinned = isPinned && !isDigestMode;
  const isSelected = selectedPostId === post.id;
  const commentCount = post?.commentCount ?? 0;
  // Someone else's post: report it, or block them (App Store guideline 1.2). Signed-in
  // people only; spectators have no account to report from. By the post's author id, not
  // the member profile, which is gone once its author deletes their account: the post
  // stays, still reportable, and still hidden if you'd blocked them.
  const authorId = post.author?.id;
  const canModerate = !!loggedInUser?.id && !!authorId && loggedInUser.id !== authorId;
  const authorBlocked = blocks.has(authorId);
  // A new block needs an account to block.
  const canBlock = !authorBlocked && !!user?.id;

  const item = (
    <>
      {/* A post (2026-11 audit, S4): a card on sheet. Who and when at the top, the
          amount at the bottom, comments as a 44px text button beside the reactions. */}
      <article
        className={cx("Post", {
          "Post--selected": isSelected,
          "Post--pinned": showPinned,
          "Post--focused": isFocused,
        })}
        ref={postRef}
        aria-label={`${user?.displayName ?? "someone"}, ${postTime}`}
      >
        <header className="Post__header">
          <div className="Post__who">
            <MemberAvatarLink userDocId={user?.id} name={user?.displayName} />
            <div className="Post__byline">
              <strong className="Post__author keep-case">{user?.displayName}</strong>
              <span className="Post__when" title={hoverTimeInfo}>
                {postTime}
                {place && <span className="keep-case"> · {place}</span>}
              </span>
            </div>
          </div>
          <div className="Post__actions">
            {showPinned && !canPin && (
              <span className="Post__pinned" title="pinned">
                <Icon type="pin" size={16} fill="white" />
                <span className="sr-only">pinned</span>
              </span>
            )}
            {/* Your pinned post: the pin stays pressed, a tap unpins it. Pinning one
                is in the ⋯ menu, with the rarer actions. */}
            {canPin && isPinned && (
              <button
                type="button"
                className="Post__pin"
                aria-pressed="true"
                aria-label="unpin"
                title="pinned: tap to unpin"
                onClick={() => void handlePinPost(post.id)}
              >
                <span className="Post__pinMark">
                  <Icon type="pin" size={16} fill="white" />
                </span>
              </button>
            )}
            {canModerate && !canEdit && (
              <Menu
                aria-label="Post actions"
                align="end"
                trigger={(trigger) => (
                  <button
                    type="button"
                    {...trigger}
                    className={cx(trigger.className, "Post__more")}
                    aria-label="post actions"
                    title="post actions"
                  >
                    ⋯
                  </button>
                )}
              >
                <MenuItem icon="warning" onSelect={() => setModerating("report")}>
                  report post
                </MenuItem>
                {canBlock && (
                  <MenuItem onSelect={() => setModerating("block")}>block this person</MenuItem>
                )}
              </Menu>
            )}
            {canEdit && (
              <Menu
                aria-label="Post actions"
                align="end"
                trigger={(trigger) => (
                  <button
                    type="button"
                    {...trigger}
                    className={cx(trigger.className, "Post__more")}
                    aria-label="post actions"
                    title="post actions"
                  >
                    ⋯
                  </button>
                )}
              >
                {canPin && !isPinned && (
                  <MenuItem icon="pin" onSelect={() => setShowPinWarning(true)}>
                    pin
                  </MenuItem>
                )}
                <MenuItem icon="pencil" onSelect={() => setCurrentlyEditingPostId(post.id)}>
                  edit
                </MenuItem>
                <MenuItem icon="trash" onSelect={() => setIsShowDeleteWarning(true)}>
                  delete
                </MenuItem>
              </Menu>
            )}
          </div>
        </header>
        <div className="Post__body">
          <div className="Post__content" data-color-mode={markdownColorMode(theme)}>
            <Markdown source={post.content} />
          </div>
          {post.imagesProcessing && (
            <div className="LogPost__images LogPost__images--processing">
              <div className="LogPost__images__skeleton" />
            </div>
          )}
          {!post.imagesProcessing && post.images && post.images.length > 0 && (
            <div className="LogPost__images">
              {post.images.map((url) => (
                <StorageImage
                  key={url}
                  src={url}
                  alt=""
                  className="LogPost__images__img"
                  loading="lazy"
                  decoding="async"
                />
              ))}
            </div>
          )}
        </div>
        <footer className="Post__footer">
          <strong className="Post__amount">{formatTotals(postAmounts(post))}</strong>
          <div className="Post__social">
            <PostReactions post={post} canReact={!isReadOnly && !isSpectator} isFirst={isFirst} />
            <button
              type="button"
              className={cx("Post__comments", { "Post__comments--unread": hasUnreadComments })}
              aria-pressed={isSelected}
              aria-label={`${commentCount} comment${commentCount === 1 ? "" : "s"}${
                hasUnreadComments ? ", new" : ""
              }`}
              onClick={handleOpenComments}
            >
              <Icon type={hasUnreadComments ? "speech-filled" : "speech"} size={18} />
              <span aria-hidden="true">
                {commentCount > 0 ? commentCount.toLocaleString() : "+"}
              </span>
            </button>
          </div>
        </footer>
      </article>
      <Modal
        isOpen={isShowDeleteWarning}
        onClose={() => setIsShowDeleteWarning(false)}
        disabled={deleteLogPost.isLoading}
      >
        <Modal.Header title={"Warning"}>Warning</Modal.Header>
        <Modal.Body>
          <p>
            Are you sure you want to <strong>delete</strong> this post?
          </p>
        </Modal.Body>
        <Modal.Actions>
          <Modal.CancelButton />
          <Button
            onClick={() => void handleDeletePost(post.id)}
            text="Delete"
            variant="danger"
            loading={deleteLogPost.isLoading}
          />
        </Modal.Actions>
      </Modal>
      <Modal
        isOpen={showPinWarning}
        onClose={() => setShowPinWarning(false)}
        disabled={updatePinnedPost.isLoading}
      >
        <Modal.Header title={"Warning"}>Warning</Modal.Header>
        <Modal.Body>
          <p>
            Are you sure you want to <strong>pin</strong> this post?
          </p>
          <p>Your currently pinned post will return to being a regular post.</p>
        </Modal.Body>
        <Modal.Actions>
          <Modal.CancelButton />
          <Button
            onClick={() => void handlePinPost(post.id)}
            text="Pin"
            variant="primary"
            loading={updatePinnedPost.isLoading}
          />
        </Modal.Actions>
      </Modal>
      {moderating === "report" && (
        <ReportModal
          target={{ targetType: "post", targetId: post.id }}
          onClose={() => setModerating(null)}
          onBlock={canBlock ? () => setModerating("block") : undefined}
        />
      )}
      {moderating === "block" && user?.id && (
        <BlockConfirmModal
          userDocId={user.id}
          name={user.displayName ?? "this person"}
          onClose={() => setModerating(null)}
        />
      )}
    </>
  );

  return authorBlocked && canModerate ? <HiddenByBlock what="post">{item}</HiddenByBlock> : item;
};

// Each item renders a markdown body via Markdown (MDEditor), which is comparatively expensive to
// re-parse. Without memoization, any list-level state change (selecting a post, opening
// comments, editing) re-renders every item. The comparator below skips a re-render when
// nothing this item displays has changed — crucially, it collapses the shared
// `selectedPostId` scalar to a per-item "am I selected?" boolean, so a selection change
// only re-renders the two items whose selected-state actually flips, not the whole list.
// Callbacks are compared by reference (callers pass stable, ref-backed handlers) so a
// skipped item can never retain a stale closure. Any new render-affecting prop must be
// added here too.
export const arePostItemPropsEqual = (prev: LogPostProps, next: LogPostProps): boolean =>
  prev.post === next.post &&
  prev.user === next.user &&
  prev.groupId === next.groupId &&
  prev.setSelectedPost === next.setSelectedPost &&
  prev.setCurrentlyEditingPostId === next.setCurrentlyEditingPostId &&
  prev.onOpenComments === next.onOpenComments &&
  prev.isMyLog === next.isMyLog &&
  prev.isDigestMode === next.isDigestMode &&
  prev.isReadOnly === next.isReadOnly &&
  prev.isPostingClosed === next.isPostingClosed &&
  prev.isSummaryView === next.isSummaryView &&
  prev.isSpectator === next.isSpectator &&
  prev.isFirst === next.isFirst &&
  prev.isFocused === next.isFocused &&
  (prev.selectedPostId === prev.post.id) === (next.selectedPostId === next.post.id);

export const LogPostItem = memo(LogPostItemComponent, arePostItemPropsEqual);

const LogPosts = memo(
  ({
    groupId,
    user,
    logs,
    isCreateNewEntry = false,
    isCreateNewEntrySet,
    isMyLog = false,
    isReadOnly = false,
    isPostingClosed = false,
    isSpectator = false,
    hasMore = false,
    isLoadingMore = false,
    onLoadMore,
    postFocus,
  }: LogPostsProps) => {
    const { markCommentsAsViewedFn } = useUserQuery();
    const { user: loggedInUser } = useCurrentUser();
    const { prefs, formatDate } = useDateFormat();

    // Financial-log entries already pulled into your own posts here, marked in the picker.
    const alreadyPulled = useMemo(
      () => pulledIdsIn(logs ?? [], loggedInUser?.id),
      [logs, loggedInUser?.id],
    );

    // Your pinned post leads the log, outside the days; the rest go under a header per
    // day in the poster's zone, carrying the day's total.
    const pinnedPostId = user.pinnedPosts?.[groupId]?.pinnedPost;
    const pinnedPost = useMemo(
      () => logs?.find((post) => post.id === pinnedPostId) ?? null,
      [logs, pinnedPostId],
    );

    const calendarMarkedPosts = useMemo(() => {
      const displayRows: Array<LogPost | DateBanner> = [];
      const now = inZone(Date.now(), user?.timezone);
      let currentDay: string | null = null;
      let dailyTotals: { [key: string]: number } = {};

      logs?.forEach((post) => {
        if (post.id === pinnedPostId) return;
        const logPostDate = toTz(post?.postDate?.seconds * 1000, post?.timezone ?? user?.timezone);
        const dayKey = logPostDate.format("YYYY-MM-DD");

        if (dayKey !== currentDay) {
          currentDay = dayKey;
          dailyTotals = {};
          displayRows.push({
            text: formatDate(logPostDate, { year: false }),
            isToday: dayKey === now.format("YYYY-MM-DD"),
            _isBanner: true,
            total: dailyTotals,
            isFuture: now.diff(logPostDate) < 0,
          });
        }

        for (const [currency, amount] of Object.entries(postAmounts(post))) {
          dailyTotals[currency] = (dailyTotals[currency] ?? 0) + amount;
        }

        displayRows.push(post);
      });

      return displayRows;
    }, [logs, prefs, pinnedPostId]);

    const firstPostId = useMemo(
      () =>
        pinnedPost?.id ??
        (calendarMarkedPosts.find((row) => !("_isBanner" in row)) as LogPost | undefined)?.id,
      [calendarMarkedPosts, pinnedPost],
    );

    const [selectedPost, setSelectedPost] = useState<LogPost | null>(null);
    const [currentlyEditingPostId, setCurrentlyEditingPostId] = useState<string | null>(null);
    const [shouldForceFresh, setShouldForceFresh] = useState(false);

    // Mirror the current selection so the memoized handler below can read it without
    // closing over it — keeping the handler reference-stable across selection changes,
    // which is what lets memoized LogPostItems skip re-rendering.
    const selectedPostRef = useRef(selectedPost);
    selectedPostRef.current = selectedPost;

    const {
      data: comments,
      isLoading: isLoadingComments,
      isSuccess: isSuccessComments,
      refreshComments,
    } = useGetComments({
      logPostId: selectedPost?.id ?? null,
      forceFresh: shouldForceFresh,
    });

    const postEditorRef = useRef<HTMLDivElement>(null);
    const postsContainerRef = useRef<HTMLDivElement>(null);
    const loadMoreSentinelRef = useRef<HTMLDivElement>(null);

    // Latest paging inputs, read by the (deliberately stable) observer below so it
    // never has to re-attach mid-scroll.
    const loadMoreRef = useRef(onLoadMore);
    const hasMoreRef = useRef(hasMore);
    const isLoadingMoreRef = useRef(isLoadingMore);
    loadMoreRef.current = onLoadMore;
    hasMoreRef.current = hasMore;
    isLoadingMoreRef.current = isLoadingMore;

    const showLoadMore = hasMore || isLoadingMore;

    // Auto-load the next page of older posts once the bottom sentinel scrolls into
    // view. The observer stays attached for the life of the sentinel and fires only on
    // intersection *changes*, so a page that adds no posts for this member (sentinel
    // never leaves view) won't retrigger — the visible "load older posts" button lets
    // the user continue in that case, keeping reads bounded to one page per action.
    useEffect(() => {
      const sentinel = loadMoreSentinelRef.current;
      if (!sentinel) return;

      const observer = new IntersectionObserver(
        (entries) => {
          if (
            entries.some((entry) => entry.isIntersecting) &&
            hasMoreRef.current &&
            !isLoadingMoreRef.current
          ) {
            loadMoreRef.current?.();
          }
        },
        // The social log's column scrolls (Group__main); without it, the page does.
        { root: sentinel.closest(".Group__main"), rootMargin: "200px" },
      );

      observer.observe(sentinel);
      return () => observer.disconnect();
    }, [showLoadMore]);

    const handleOpenComments = useCallback(
      (post: LogPost, hasUnreadComments: boolean) => {
        // Always set shouldForceFresh based on whether we're opening a different post
        // or if the same post has unread comments
        const isNewPost = selectedPostRef.current?.id !== post.id;
        // The open post's comments button closes them again (wide screens, where the
        // column stays open beside the feed).
        if (!isNewPost && !hasUnreadComments) {
          setSelectedPost(null);
          return;
        }
        const shouldRefresh = (isNewPost || hasUnreadComments) && !isReadOnly;

        if (isNewPost) track("open_comments", { has_comments: !!post.commentCount });
        setShouldForceFresh(shouldRefresh);
        setSelectedPost(post);
      },
      [isReadOnly],
    );

    useEffect(() => {
      isCreateNewEntrySet(false);
    }, []);

    useEffect(() => {
      if (isCreateNewEntry) {
        postEditorRef.current?.scrollIntoView({ behavior: "smooth" });
      }
    }, [isCreateNewEntry, postEditorRef]);

    // Reset when switching to another member's log (by user doc id: other members'
    // auth uids aren't readable).
    useEffect(() => {
      setSelectedPost(null);
      setShouldForceFresh(false);
    }, [user?.id]);

    useEffect(() => {
      if (!selectedPost) {
        setShouldForceFresh(false);
      }
    }, [selectedPost]);

    // A followed link: scroll to the post, and for a comment open the comments
    // panel on it. Declared after the userId reset above, so when the link also switched
    // members, the reset runs first and this selection wins.
    const [focusedPostId, setFocusedPostId] = useState<string | null>(null);
    const [focusCommentId, setFocusCommentId] = useState<string | undefined>();
    const handledFocusKey = useRef<number>();
    useEffect(() => {
      if (!postFocus || handledFocusKey.current === postFocus.key) return;
      const post = logs.find((p) => p.id === postFocus.postId);
      if (!post) return;
      handledFocusKey.current = postFocus.key;
      setFocusedPostId(post.id);
      if (postFocus.commentId) {
        setFocusCommentId(postFocus.commentId);
        handleOpenComments(post, true);
      }
    }, [postFocus, logs, handleOpenComments]);
    useEffect(() => {
      if (!focusedPostId) return;
      const timer = setTimeout(() => setFocusedPostId(null), POST_FOCUS_MS);
      return () => clearTimeout(timer);
    }, [focusedPostId]);

    useEffect(() => {
      // Not gated on isReadOnly: opening a post on a completed group must still be
      // able to clear a stuck comment notification. The commentsAreUnseen guard makes
      // this a one-time write (and reads nothing beyond already-loaded post data).
      if (
        !isSpectator &&
        loggedInUser &&
        selectedPost?.commentCount &&
        selectedPost.commentCount > 0
      ) {
        // Only write when there are actually new comments to mark as read.
        if (commentsAreUnseen(selectedPost, loggedInUser.commentSubscriptions)) {
          markCommentsAsViewedFn({
            userId: loggedInUser.id,
            logPostId: selectedPost.id,
          });
        }
      }
    }, [selectedPost?.id, loggedInUser?.userId]);

    const renderPost = (post: LogPost) => {
      if (currentlyEditingPostId === post.id) {
        return (
          <LogPostEditor
            key={post.id}
            type={"edit"}
            postId={post.id}
            groupId={groupId}
            isCreateNewEntrySet={isCreateNewEntrySet}
            setCurrentlyEditingPostId={setCurrentlyEditingPostId}
            content={post.content}
            amounts={postAmounts(post)}
            pulledEntryIds={post.pulledEntryIds}
            alreadyPulled={alreadyPulled}
            primaryCurrency={post.currency}
            date={post.postDate?.seconds * 1000}
            isPinned={post.id === pinnedPostId}
            timezone={post.timezone ?? undefined}
            timezonePlace={post.timezonePlace ?? null}
          />
        );
      }
      return (
        <LogPostItem
          key={post.id}
          user={(isMyLog ? loggedInUser : undefined) ?? user}
          groupId={groupId}
          post={post}
          isMyLog={isMyLog}
          isReadOnly={isReadOnly}
          isPostingClosed={isPostingClosed}
          isSpectator={isSpectator}
          isFirst={post.id === firstPostId}
          isFocused={post.id === focusedPostId}
          isDigestMode={false}
          selectedPostId={selectedPost?.id ?? null}
          setSelectedPost={setSelectedPost}
          setCurrentlyEditingPostId={setCurrentlyEditingPostId}
          onOpenComments={handleOpenComments}
        />
      );
    };

    return (
      <>
        <div className="LogPosts">
          <div ref={postsContainerRef} className="LogPosts__posts">
            {isCreateNewEntry && !isSpectator && isMyLog && (
              <LogPostEditor
                ref={postEditorRef}
                type="new"
                groupId={groupId}
                alreadyPulled={alreadyPulled}
                isCreateNewEntrySet={isCreateNewEntrySet}
                setCurrentlyEditingPostId={setCurrentlyEditingPostId}
              />
            )}

            {pinnedPost && renderPost(pinnedPost)}

            {calendarMarkedPosts.map((item, i) => {
              if (!("_isBanner" in item)) return renderPost(item);
              if (item.isFuture) return null;
              // Today keeps the black bar, once per list; earlier days are section labels.
              return (
                <SectionLabel
                  key={`day-${i}`}
                  as="h3"
                  variant={item.isToday ? "today" : "default"}
                  className="LogPosts__day"
                  aside={formatTotals(item.total)}
                >
                  {item.isToday ? `today · ${item.text}` : item.text}
                </SectionLabel>
              );
            })}
            {calendarMarkedPosts.length > 0 && (
              <div
                className={cx("LogPosts__posts__filler", {
                  "LogPosts__posts__filler--active": selectedPost?.id,
                })}
              ></div>
            )}
            {calendarMarkedPosts.length === 0 && !pinnedPost && (
              <div className="LogPosts__error LogPosts__empty">No log entries yet</div>
            )}
            {showLoadMore && (
              <div className="LogPosts__loadMore" ref={loadMoreSentinelRef}>
                {isLoadingMore ? (
                  <span className="LogPosts__loadMore__status" role="status">
                    Loading older posts
                    <LoadingDots label="" />
                  </span>
                ) : (
                  <Button
                    text="Load older posts"
                    size="md"
                    variant="primary"
                    onClick={() => onLoadMore?.()}
                  />
                )}
              </div>
            )}
          </div>
        </div>
        <CommentsPane post={selectedPost} onClose={() => setSelectedPost(null)}>
          {selectedPost && (
            <LogPostComments
              currentLogAuthorId={selectedPost.author.id}
              postId={selectedPost.id}
              comments={comments}
              isLoadingComments={isLoadingComments}
              isSuccessComments={isSuccessComments}
              refreshComments={refreshComments}
              isReadOnly={isReadOnly}
              isSpectator={isSpectator}
              focusCommentId={focusCommentId}
            />
          )}
        </CommentsPane>
      </>
    );
  },
);

export default LogPosts;
