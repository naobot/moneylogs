import cx from "classnames";
import { Dispatch, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useCurrentUser } from "@/contexts";
import { LogPost } from "@/types/user";

import { track } from "@/utils/analytics";
import { useUserQuery } from "@/hooks/useUserQuery";
import { useGetComments } from "@/hooks/useGetLogPostComments";
import LogPostEditor from "./LogPostEditor";
import { postAmounts } from "@/utils/postAmounts";
import { pulledIdsIn } from "@/utils/pullLines";
import { LogPostItem } from "./LogPosts";
import LogPostComments from "./LogPostComments";
import CommentsPane from "./CommentsPane";
import SectionLabel from "@/components/SectionLabel";
import PeriodNav from "@/features/ledger/components/PeriodNav";
import { formatTotals } from "@/utils/ledgerEntries";
import dayjs from "@/utils/configuredDayjs";
import { inZone } from "@/utils/timezone";
import { FullUserData } from "@/hooks/useGetGroupUsers";
import { UserData } from "@/hooks/useGetUserInfo";
import { commentsAreUnseen } from "@/utils/unread";
import { formatDate } from "@/utils/dateFormat";

const AllLogsDigest = ({
  groupId,
  logs,
  members,
  isCreateNewEntrySet,
  isReadOnly = false,
  isPostingClosed = false,
  isSpectator = false,
  hasMore = false,
  isLoadingMore = false,
  onLoadMore,
}: {
  groupId: string;
  logs: LogPost[];
  // Passed down already-loaded from Group so the digest never renders with an
  // empty member map. Fetching members here instead caused a flash: on the first
  // render the map was empty, so pinned posts weren't filtered out and posts were
  // bucketed by the viewer's timezone rather than each author's.
  members: FullUserData[];
  isCreateNewEntrySet: Dispatch<React.SetStateAction<boolean>>;
  isReadOnly: boolean;
  isPostingClosed?: boolean;
  isSpectator?: boolean;
  // Older posts beyond the loaded window (active logs page 200 posts at a time).
  hasMore?: boolean;
  isLoadingMore?: boolean;
  onLoadMore?: () => void;
}) => {
  const { markCommentsAsViewedFn } = useUserQuery();
  const { user: loggedInUser } = useCurrentUser();
  // Financial-log entries already pulled into your own posts here, marked in the picker.
  const alreadyPulled = useMemo(
    () => pulledIdsIn(logs ?? [], loggedInUser?.id),
    [logs, loggedInUser?.id],
  );

  const memberMap = useMemo(() => {
    const result = new Map<string, FullUserData>();

    members.forEach((member) => result.set(member.id, member));

    return result;
  }, [members]);

  const viewerTz = loggedInUser?.timezone || dayjs.tz.guess();

  // Each post belongs to the calendar day of the poster's own timezone:
  // the post's travel override, else the author's profile timezone
  const logsWithDayKeys = useMemo(() => {
    return logs
      .filter((log) => {
        const authorsPinnedPost = memberMap.get(log.author.id)?.pinnedPosts?.[groupId]?.pinnedPost;
        return authorsPinnedPost !== log.id;
      })
      .map((log) => {
        const posterTz = log.timezone ?? memberMap.get(log.author.id)?.timezone ?? viewerTz;
        return {
          log,
          dayKey: inZone(log.postDate.seconds * 1000, posterTz).format("YYYY-MM-DD"),
        };
      });
  }, [logs, memberMap, groupId, viewerTz]);

  const dayKeys = useMemo(
    () => [...new Set(logsWithDayKeys.map((l) => l.dayKey))].sort(),
    [logsWithDayKeys],
  );

  const today = inZone(Date.now(), viewerTz).format("YYYY-MM-DD");
  const latestPostDay = dayKeys[dayKeys.length - 1];

  // Land on the most recent day with posts; browse back to the first post day and
  // forward up to today (active groups) or the last post day (ended groups).
  const defaultDay = latestPostDay ?? today;
  const firstPostDay = dayKeys[0];
  const minDay = firstPostDay && firstPostDay < defaultDay ? firstPostDay : defaultDay;
  const maxDay = isReadOnly
    ? defaultDay
    : latestPostDay && latestPostDay > today
      ? latestPostDay
      : today;

  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const currentDay = selectedDay ?? defaultDay;

  useEffect(() => {
    setSelectedDay(null);
  }, [groupId]);

  const visibleLogs = useMemo(
    () => logsWithDayKeys.filter((l) => l.dayKey === currentDay).map((l) => l.log),
    [logsWithDayKeys, currentDay],
  );

  const [selectedPost, setSelectedPost] = useState<LogPost | null>(null);
  const [currentlyEditingPostId, setCurrentlyEditingPostId] = useState<string | null>(null);
  const [shouldForceFresh, setShouldForceFresh] = useState(false);

  // Mirror the current selection so the memoized handler below stays reference-stable
  // across selection changes, letting memoized LogPostItems skip re-rendering.
  const selectedPostRef = useRef(selectedPost);
  selectedPostRef.current = selectedPost;

  // Single instance of the comment hook
  const {
    data: comments,
    isLoading: isLoadingComments,
    isSuccess: isSuccessComments,
    refreshComments,
  } = useGetComments({
    logPostId: selectedPost?.id ?? null,
    forceFresh: shouldForceFresh,
  });

  // Only the most recent posts are loaded at first, so the oldest loaded day may be
  // partial and earlier days may exist: reaching it fetches the next page. Re-runs
  // after each page until that day is complete or the history runs out.
  const isAtLoadedEdge = hasMore && (!firstPostDay || currentDay <= firstPostDay);
  useEffect(() => {
    if (isAtLoadedEdge && !isLoadingMore) onLoadMore?.();
  }, [isAtLoadedEdge, isLoadingMore, firstPostDay]);

  const canGoBack = currentDay > minDay || hasMore;

  const goToDay = (offset: number) => {
    const target = dayjs(currentDay).add(offset, "day").format("YYYY-MM-DD");
    if ((target < minDay && !hasMore) || target > maxDay) return;
    setSelectedDay(target);
    setSelectedPost(null);
  };

  const handleOpenComments = useCallback(
    (post: LogPost, hasUnreadComments: boolean) => {
      // Always set shouldForceFresh based on whether we're opening a different post
      // or if the same post has unread comments
      const isNewPost = selectedPostRef.current?.id !== post.id;
      // The open post's comments button closes them again (wide screens).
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
    setSelectedPost(null);
    setShouldForceFresh(false);
  }, []);

  useEffect(() => {
    if (!selectedPost) {
      setShouldForceFresh(false);
    }
  }, [selectedPost]);

  useEffect(() => {
    if (
      loggedInUser &&
      !isSpectator &&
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

  const dayTotal = useMemo(() => {
    const total: Record<string, number> = {};
    for (const post of visibleLogs) {
      for (const [currency, amount] of Object.entries(postAmounts(post))) {
        total[currency] = (total[currency] ?? 0) + amount;
      }
    }
    return total;
  }, [visibleLogs]);
  const dayLabel = formatDate(dayjs(currentDay), { year: false });
  const isToday = currentDay === today;

  return (
    <>
      <div className="LogPosts LogPosts--digest">
        <div className="LogPosts__posts">
          {/* One day at a time: the stepper, then the day's header with its total (today
              keeps the black bar). */}
          <PeriodNav
            label={dayLabel}
            kind="day"
            onPrevious={canGoBack ? () => goToDay(-1) : undefined}
            onNext={currentDay < maxDay ? () => goToDay(1) : undefined}
          />
          <SectionLabel
            as="h3"
            variant={isToday ? "today" : "default"}
            className="LogPosts__day"
            aside={formatTotals(dayTotal)}
          >
            {isToday ? `today · ${dayLabel}` : dayLabel}
          </SectionLabel>
          {visibleLogs.map((item: LogPost, i) => {
            const isMyPost = item.author.id == loggedInUser?.id;
            const authorData = memberMap.get(item.author.id);

            if (currentlyEditingPostId === item.id) {
              return (
                <LogPostEditor
                  key={item.id}
                  type={"edit"}
                  postId={item.id}
                  groupId={groupId}
                  isCreateNewEntrySet={isCreateNewEntrySet}
                  setCurrentlyEditingPostId={setCurrentlyEditingPostId}
                  content={item.content}
                  amounts={postAmounts(item)}
                  pulledEntryIds={item.pulledEntryIds}
                  alreadyPulled={alreadyPulled}
                  primaryCurrency={item.currency}
                  date={item.postDate?.seconds * 1000}
                  timezone={item.timezone ?? undefined}
                  timezonePlace={item.timezonePlace ?? null}
                />
              );
            }

            return (
              <LogPostItem
                key={item.id}
                user={(isMyPost && loggedInUser ? loggedInUser : authorData) as UserData}
                groupId={groupId}
                post={item}
                isDigestMode={true}
                isMyLog={isMyPost}
                isReadOnly={isReadOnly}
                isPostingClosed={isPostingClosed}
                isSpectator={isSpectator}
                isFirst={i === 0}
                selectedPostId={selectedPost?.id ?? null}
                setSelectedPost={setSelectedPost}
                setCurrentlyEditingPostId={setCurrentlyEditingPostId}
                onOpenComments={handleOpenComments}
              />
            );
          })}
          {visibleLogs.length > 0 && (
            <div
              className={cx("LogPosts__posts__filler", {
                "LogPosts__posts__filler--active": selectedPost?.id,
              })}
            ></div>
          )}
          {visibleLogs.length == 0 &&
            (isAtLoadedEdge ? (
              <div className="LogPosts__empty">Loading older entries…</div>
            ) : (
              <div className="LogPosts__error LogPosts__empty">No log entries yet</div>
            ))}
        </div>
      </div>
      <CommentsPane post={selectedPost} onClose={() => setSelectedPost(null)}>
        {selectedPost && (
          <LogPostComments
            currentLogAuthorId={selectedPost.author?.id}
            postId={selectedPost.id}
            comments={comments}
            isLoadingComments={isLoadingComments}
            isSuccessComments={isSuccessComments}
            refreshComments={refreshComments}
            isReadOnly={isReadOnly}
            isSpectator={isSpectator}
          />
        )}
      </CommentsPane>
    </>
  );
};

export default AllLogsDigest;
