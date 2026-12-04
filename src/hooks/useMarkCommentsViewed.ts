import { useEffect } from "react";

import { useCurrentUser } from "@/contexts";
import { useUserQuery } from "@/hooks/useUserQuery";
import type { LogPost } from "@/types/user";
import { commentsAreUnseen } from "@/utils/unread";
import { reportError } from "@/utils/reportError";

/**
 * Marks a post's comments as viewed for as long as its comments are open.
 *
 * Pass the live post (from the posts listener), not the copy taken when it was opened.
 * The effect re-checks whenever the post's `latestCommentAt` or the viewer's own
 * marker changes. Three things it has to catch:
 * - a comment that arrives while the comments are open,
 * - `latestCommentAt` being stamped by the Cloud Function just after the post was opened,
 * - the viewer's user doc landing after the post was opened.
 * Keyed only on the post id, it missed all three and the badge stayed lit until the
 * comments were closed and opened again.
 *
 * The commentsAreUnseen guard keeps this to one write per new comment: a write still in
 * flight reads back as `null` and counts as seen.
 */
export const useMarkCommentsViewed = (post: LogPost | null | undefined, isSpectator?: boolean) => {
  const { user } = useCurrentUser();
  const { markCommentsAsViewedFn } = useUserQuery();

  const postId = post?.id;
  const userDocId = user?.id;
  const unseen = commentsAreUnseen(post ?? undefined, user?.commentSubscriptions);
  // Also keyed on this, so a newer comment re-checks even while `unseen` stays true.
  const latestCommentSeconds = post?.latestCommentAt?.seconds;

  useEffect(() => {
    // Not gated on read-only logs: opening a post on a completed group must still be
    // able to clear a stuck comment badge.
    if (isSpectator || !userDocId || !postId || !unseen) return;
    markCommentsAsViewedFn({ userId: userDocId, logPostId: postId }).catch((err) =>
      reportError(err, { feature: "log_post", action: "mark_comments_viewed", level: "warning" }),
    );
    // markCommentsAsViewedFn is a fresh closure each render; it only uses its arguments.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [postId, userDocId, unseen, latestCommentSeconds, isSpectator]);
};

export default useMarkCommentsViewed;
