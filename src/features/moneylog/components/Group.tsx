import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import dayjs from "@/utils/configuredDayjs";
import {
  personalStart,
  personalEnd,
  absoluteEnd,
  timeUntilReadOnly,
} from "@/utils/groupBoundaries";

import { useCurrentUser } from "@/contexts";

import CopyTextArea from "@/features/layout/components/CopyTextArea";
import LogsMenu from "@/features/moneylog/components/LogsMenu";
import { ActiveLog } from "@/features/moneylog/components/ActiveLog";
import { useGetGroupUsers } from "@/hooks/useGetGroupUsers";
import { UserData } from "@/hooks/useGetUserInfo";
import { Group as GroupType } from "@/types/user";
import { useGetLogPosts } from "@/hooks/useGetLogPosts";
import { useUserQuery } from "@/hooks/useUserQuery";
import { useNow } from "@/hooks/useNow";
import { memberHasUnreadPosts } from "@/utils/unread";
import { readPostLink, resolvePostLink, withoutPostLink } from "@/utils/postLink";
import { useToastContext } from "@/hooks/useToastContext";

import cx from "classnames";
import LogsSummary from "./LogsSummary/LogsSummary";
import TitleBar from "@/components/TitleBar";
import Segmented from "@/components/Segmented";
import HintButton from "@/components/HintButton";
import Menu, { MenuItem } from "@/components/Menu";
import useMediaQuery from "@/hooks/useMediaQuery";
import { CommentsAsideContext } from "./LogPosts/commentsAside";
import { socialLogPhase, socialLogStatus } from "@/utils/socialStatus";
import { postAmounts } from "@/utils/postAmounts";
import { formatTotals } from "@/utils/ledgerEntries";
import { inZone } from "@/utils/timezone";
import Modal from "@/components/Modal";
import TutorialTooltip from "@/components/TutorialTooltip";
import { useTutorial } from "@/contexts/TutorialContext";
import LogActionsModal from "@/features/logActions/LogActionsModal";
import { creatorUid } from "@/utils/logOwnership";
import { useDateFormat } from "@/utils/dateFormat";
import { MemberNamesContext, MemberProfilesContext } from "./LogPosts/memberNames";
import type { PostFocus } from "./LogPosts/LogPosts";
import { reportError } from "@/utils/reportError";
import { shareUrl } from "@/utils/shareUrl";
import { storage } from "@/platform";
import ShareLinkButton from "@/features/layout/components/ShareLinkButton";
import InviteFriends from "@/features/invites/FriendPicker";
import { parseReferenceArray } from "@/utils/helpers";

import "./Group.scss";

/**
 * When the sidebar and the comments column show (Group.scss stacks the page at max-width:
 * md, 768px). One pixel past md so the two never disagree at exactly 768px.
 */
const COLUMNS_QUERY = "(min-width: 769px)";

const agreeWarningKey = (groupId: string) => `ML__${groupId}__agreeWarning`;
const agreedToEndWarning = (groupId: string) => storage.get(agreeWarningKey(groupId)) === "1";

export const Group = ({
  group,
  groupId,
  isSpectator = false,
}: {
  group: GroupType;
  groupId: string;
  isSpectator?: boolean;
}) => {
  const { user: loggedInUser } = useCurrentUser();
  // const { pathname } = useLocation()
  const { updateViewTrackingFn } = useUserQuery();
  const { formatDate, formatDateTime } = useDateFormat();
  const wide = useMediaQuery(COLUMNS_QUERY);
  const [aside, setAside] = useState<HTMLDivElement | null>(null);
  const { showNewEntryTip, dismissNewEntryTip, onNewEntryClicked } = useTutorial();
  const { showToast } = useToastContext();
  const [searchParams, setSearchParams] = useSearchParams();

  // Ticking clock, so the boundary crossings below re-evaluate on their own rather
  // than freezing at whatever they were when the page first rendered.
  const now = useNow();

  // Default view: a member's own log while the group is active (the Daily Digest
  // for spectators, who have none), Log Group Summary once it has fully ended (see
  // the reset effect below, which is the source of truth)
  const [displayAll, setDisplayAll] = useState(
    () => isSpectator && absoluteEnd(group).isAfter(dayjs()),
  );
  const [displayUser, setDisplayUser] = useState<UserData | null>(
    isSpectator ? null : (loggedInUser ?? null),
  );
  const [displaySummary, setDisplaySummary] = useState(() => absoluteEnd(group).isBefore(dayjs()));
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [showManageModal, setShowManageModal] = useState(false);
  const [showEndWarningModal, setShowEndWarningModal] = useState(false);
  // A post linked from a notification (?post=&comment=), once it's been found.
  const [postFocus, setPostFocus] = useState<PostFocus | null>(null);
  // The group whose default view a followed link replaced, so the reset below leaves
  // that view alone (the user's profile can land after the link was followed).
  const linkedGroupRef = useRef<string | null>(null);

  const isFutureGroup = useMemo(() => {
    return personalStart(group, loggedInUser?.timezone).isAfter(now);
  }, [group, loggedInUser?.timezone, now]);

  const endingSoon = useMemo(() => {
    const end = personalEnd(group, loggedInUser?.timezone);
    return end.isAfter(now) && end.diff(now, "second") < 86400;
  }, [group, loggedInUser?.timezone, now]);
  // Read on every render: agreeing only writes storage, with no state change of its own.
  const neverViewedWarningModal = endingSoon && !agreedToEndWarning(groupId);

  const [isCreateNewEntry, isCreateNewEntrySet] = useState(false);

  const { users: members, isLoading: isLoadingMembers } = useGetGroupUsers(groupId);

  const memberNames = useMemo(
    () => new Map(members.map((member) => [member.id, member.displayName])),
    [members],
  );

  // Members are public profiles, so their avatars come along.
  const memberProfiles = useMemo(
    () =>
      new Map(
        members.map((member) => [
          member.id,
          { displayName: member.displayName, avatar: member.avatar ?? null },
        ]),
      ),
    [members],
  );

  // Personal end: this user's posting window has closed
  const isPostingClosed = useMemo(() => {
    return personalEnd(group, loggedInUser?.timezone).isBefore(now);
  }, [group, loggedInUser?.timezone, now]);

  // Absolute end: the group is fully closed for all users in all timezones
  const isReadOnly = useMemo(() => {
    return absoluteEnd(group).isBefore(now);
  }, [group, now]);

  const logPostRes = useGetLogPosts({ groupId, isArchived: isReadOnly });

  const memberIds = useMemo(() => {
    if (!members) return [];
    return members.map((ref) => ref.id);
  }, [groupId, members]);

  const isActiveLogMyLog = useMemo(() => {
    return loggedInUser?.id === displayUser?.id;
  }, [loggedInUser, displayUser]);

  const userTz = loggedInUser?.timezone || dayjs.tz.guess();
  const displayStart = useMemo(
    () =>
      group.startWallClock ? dayjs.tz(group.startWallClock, userTz) : dayjs(group.start.toDate()),
    [group, userTz],
  );
  const displayEnd = useMemo(
    () => (group.endWallClock ? dayjs.tz(group.endWallClock, userTz) : dayjs(group.end.toDate())),
    [group, userTz],
  );

  useEffect(() => {
    if (linkedGroupRef.current === groupId) return;
    if (isReadOnly) {
      // Completed logs open on the group summary
      setDisplayUser(null);
      setDisplayAll(false);
      setDisplaySummary(true);
      return;
    }
    // Active logs open on the member's own log; spectators get the Daily Digest
    if (isSpectator) {
      setDisplayAll(true);
      setDisplayUser(null);
    } else if (loggedInUser) {
      setDisplayUser(loggedInUser);
      setDisplayAll(false);
    }
    setDisplaySummary(false);
  }, [loggedInUser?.id, groupId, isSpectator, isReadOnly]);

  useEffect(() => {
    isCreateNewEntrySet(false);
    setShowInviteModal(false);
  }, [group]);

  // Follow a post link: page through older posts until it turns up, open its author's
  // log, and hand the post (and comment) to LogPosts to scroll to. Then drop the params,
  // so going back or switching members doesn't jump again.
  const postLink = useMemo(() => readPostLink(searchParams), [searchParams]);
  const { posts, hasMore, isLoadingMore, loadMore } = logPostRes;
  useEffect(() => {
    if (!postLink || !logPostRes.isSuccess || isLoadingMembers) return;
    const found = resolvePostLink(posts, postLink.postId, { hasMore, isLoadingMore });
    if (found.status === "waiting") return;
    if (found.status === "load-more") {
      loadMore();
      return;
    }
    setSearchParams((prev) => withoutPostLink(prev), { replace: true });
    if (found.status === "missing") {
      showToast("That post isn't in this log any more.", "error");
      return;
    }
    const author = members.find((m) => m.id === found.post.author.id);
    linkedGroupRef.current = groupId;
    setDisplaySummary(false);
    if (author) {
      setDisplayUser(author as unknown as UserData);
      setDisplayAll(false);
      setPostFocus({ ...postLink, key: Date.now() });
    } else {
      // The author has left the log: their posts still show in the digest.
      setDisplayAll(true);
    }
  }, [postLink, logPostRes.isSuccess, posts, hasMore, isLoadingMore, isLoadingMembers, members]);

  useEffect(() => {
    if (!agreedToEndWarning(groupId)) {
      setShowEndWarningModal(endingSoon);
    }
  }, [endingSoon]);

  useEffect(() => {
    const updateViewTracking = async () => {
      // Runs on completed (read-only) groups too: a post notification left unread
      // when the group ended can still be cleared by viewing. The memberHasUnreadPosts
      // guard below keeps this to a single write, so it never returns.
      if (isSpectator) return;
      // Only track if we have all required data and user is viewing someone else's logs
      if (!loggedInUser?.id || !groupId || !displayUser?.id) return;
      // Both by user doc id; the viewer must be a member and so must the person viewed.
      const viewingUserDocRefId = loggedInUser.id;
      const viewedUserDocRefId = displayUser.id;
      if (!memberIds.includes(viewingUserDocRefId) || !memberIds.includes(viewedUserDocRefId)) {
        return;
      }

      // Your own log never shows a post bell, so tracking your own views is pointless.
      if (viewedUserDocRefId === viewingUserDocRefId) return;

      // Only write when there's genuinely a new post to mark as read; idly clicking
      // back to a member you're caught up on shouldn't touch the database. This also
      // reads false while our own write is still in flight, so the re-runs triggered by
      // `members` landing can't queue a duplicate write.
      const viewedMember = members.find((m) => m.id === viewedUserDocRefId);
      if (
        !memberHasUnreadPosts({
          member: viewedMember,
          viewTracking: loggedInUser.viewTracking,
          groupId,
        })
      ) {
        return;
      }

      try {
        await updateViewTrackingFn({
          userId: viewingUserDocRefId,
          logGroupId: groupId,
          viewedUserId: viewedUserDocRefId,
        });
      } catch (error) {
        reportError(error, {
          feature: "log_group",
          action: "update_view_tracking",
          level: "warning",
        });
      }
    };

    updateViewTracking();
    // `members` belongs here, not just the ids: useGetGroupUsers paints from a
    // localStorage cache that omits `lastUpdated`, so an early run sees every member as
    // "nothing new" and skips the write. Without this dep the effect never retries once
    // the real snapshot lands, and the bell stays lit for a log the user already read.
    // It's identity-stable unless the member set really changed.
  }, [displayUser?.id, loggedInUser?.id, groupId, members]);

  const handleUserChange = (newUser?: unknown) => {
    if (newUser) {
      setDisplayUser(newUser as UserData);
      setDisplayAll(false);
      setDisplaySummary(false);
    } else {
      setDisplayAll(true);
      setDisplaySummary(false);
    }

    setTimeout(() => {
      const logPostsContainer = document.querySelector(".Group__main");

      if (logPostsContainer) {
        logPostsContainer.scrollTo({
          top: 0,
          behavior: "smooth",
        });
      }
    }, 100);
  };

  const handleViewSummary = () => {
    setDisplayUser(null);
    setDisplayAll(false);
    setDisplaySummary(true);

    setTimeout(() => {
      const logPostsContainer = document.querySelector(".Group__main");

      if (logPostsContainer) {
        logPostsContainer.scrollTo({
          top: 0,
          behavior: "smooth",
        });
      }
    }, 100);
  };

  const memberCount = group.members?.length ?? 0;
  const spotsLeft = (group.max_participants ?? 0) - memberCount;
  const canInvite = !isPostingClosed && !isSpectator && spotsLeft > 0;
  const kind = `log group · ${memberCount} member${memberCount === 1 ? "" : "s"}`;
  const meta = canInvite ? `${kind} · ${spotsLeft} spot${spotsLeft > 1 ? "s" : ""} left` : kind;

  const phase = socialLogPhase({ isFuture: isFutureGroup, isPostingClosed, isReadOnly });
  const status = socialLogStatus({
    phase,
    start: displayStart,
    end: displayEnd,
    now: inZone(now.valueOf(), userTz),
    readyIn: timeUntilReadOnly(group, now),
    formatDay: (d) => formatDate(d, { year: false }),
  });
  // Everyone's spending so far (in all, once ended), once every post is loaded: a
  // partial sum would be wrong.
  const spentSoFar = useMemo(() => {
    if (!logPostRes.isSuccess || logPostRes.hasMore) return null;
    const total: Record<string, number> = {};
    for (const post of logPostRes.posts) {
      for (const [currency, amount] of Object.entries(postAmounts(post))) {
        total[currency] = (total[currency] ?? 0) + amount;
      }
    }
    return Object.keys(total).length ? formatTotals(total) : null;
  }, [logPostRes.isSuccess, logPostRes.hasMore, logPostRes.posts]);

  // Digest | summary. The summary opens once the log has ended for everyone; until then
  // the greyed option says when.
  const summaryHint = isPostingClosed
    ? `The summary is ready ${timeUntilReadOnly(group, now)}, once everyone's posting window has closed.`
    : `The summary opens once the log has ended for everyone, in every timezone: ${formatDateTime(
        inZone(absoluteEnd(group).valueOf(), userTz),
      )}.`;
  const view = displaySummary ? "summary" : "digest";
  const views = [
    { id: "digest" as const, label: "digest" },
    {
      id: "summary" as const,
      label: "summary",
      disabled: !isReadOnly,
      hint: isReadOnly ? undefined : summaryHint,
    },
  ];
  const changeView = (next: "digest" | "summary") =>
    next === "summary" ? handleViewSummary() : handleUserChange();

  const canPost =
    !isPostingClosed &&
    !displayAll &&
    !displaySummary &&
    isActiveLogMyLog &&
    !isFutureGroup &&
    !isSpectator;
  const today = inZone(now.valueOf(), userTz);
  const newPostWhere = [
    formatDate(today, { year: false }).toLowerCase(),
    loggedInUser?.displayLocation,
  ]
    .filter(Boolean)
    .join(" · ");

  const endingSoonAction = !isPostingClosed && endingSoon && (
    <TitleBar.Action
      label="ending soon"
      icon="warning"
      className="Group__warning"
      onClick={() => setShowEndWarningModal(true)}
    />
  );
  const invite = canInvite && (
    <TitleBar.Action
      label="invite"
      icon="plus"
      className="Group__invite"
      onClick={() => setShowInviteModal(true)}
    />
  );

  const ready = logPostRes.isSuccess && !isLoadingMembers && !!groupId;
  const memberPicker = (layout: "strip" | "list") =>
    ready && (
      <LogsMenu
        layout={layout}
        logMembers={members}
        logPosts={logPostRes.posts}
        displayAll={displayAll}
        displaySummary={displaySummary}
        displayUser={displayUser}
        onChangeUser={handleUserChange}
        groupId={groupId}
        maxMembers={group.max_participants}
        loadingMemberCount={Math.max(0, memberCount - members.length)}
      />
    );

  return (
    <MemberNamesContext.Provider value={memberNames}>
      <MemberProfilesContext.Provider value={memberProfiles}>
        <CommentsAsideContext.Provider value={wide ? aside : null}>
          <div className="Group">
            {/* The title bar with digest | summary flush under it on phones: one unit. */}
            <div className="Group__head">
              <TitleBar
                title={<span className="keep-case">{group.title}</span>}
                titleText={group.title}
                meta={meta}
              >
                {endingSoonAction}
                {wide ? (
                  !isSpectator && (
                    <TitleBar.Action
                      label="manage"
                      icon="gear"
                      onClick={() => setShowManageModal(true)}
                    />
                  )
                ) : (
                  <>
                    {invite}
                    {!isSpectator && (
                      // Phones: the rarer tools behind one ⋯.
                      <Menu
                        aria-label="Log actions"
                        align="end"
                        trigger={(trigger) => (
                          <TitleBar.Action
                            {...trigger}
                            label="log actions"
                            glyph="⋯"
                            className={`${trigger.className} Group__more`}
                          />
                        )}
                      >
                        <MenuItem icon="gear" onSelect={() => setShowManageModal(true)}>
                          manage
                        </MenuItem>
                      </Menu>
                    )}
                  </>
                )}
                {wide && invite}
              </TitleBar>
              {!wide && (
                <div className="Group__views">
                  <Segmented
                    flush
                    aria-label="View"
                    value={view}
                    options={views}
                    onChange={changeView}
                  />
                </div>
              )}
            </div>

            <div className="Group__layout">
              {wide && (
                <nav className="GroupSidebar" aria-label="Log views">
                  <div
                    className="GroupSidebar__stack GroupSidebar__stack--views"
                    role="group"
                    aria-label="View"
                  >
                    {views.map((v) =>
                      v.disabled ? (
                        <HintButton key={v.id} className="GroupSidebar__item" hint={v.hint}>
                          {v.label}
                        </HintButton>
                      ) : (
                        <button
                          key={v.id}
                          type="button"
                          className={cx("GroupSidebar__item", {
                            "GroupSidebar__item--active": view === v.id,
                          })}
                          aria-pressed={view === v.id}
                          // The digest here is everyone's: a member's log is picked below.
                          onClick={() =>
                            v.id === "summary" ? handleViewSummary() : handleUserChange()
                          }
                        >
                          {v.label}
                        </button>
                      ),
                    )}
                  </div>
                  {memberPicker("list")}
                </nav>
              )}

              <div className="Group__main">
                <div className="Group__status">
                  <span className="Group__status__when">{status}</span>
                  {spentSoFar && (
                    <strong className="Group__status__total">
                      {spentSoFar} {isReadOnly ? "in all" : "so far"}
                    </strong>
                  )}
                </div>
                {!wide && memberPicker("strip")}

                {canPost && !isCreateNewEntry && (
                  <div className="Group__new">
                    {showNewEntryTip && (
                      <TutorialTooltip
                        text="Click here to create your first log post"
                        onDismiss={dismissNewEntryTip}
                        position="bottom"
                      />
                    )}
                    <button
                      type="button"
                      className="Group__new__bar"
                      onClick={() => {
                        isCreateNewEntrySet(true);
                        onNewEntryClicked();
                      }}
                    >
                      <strong>[+] new post</strong>
                      <span className="Group__new__where keep-case">{newPostWhere}</span>
                    </button>
                  </div>
                )}

                {logPostRes.isError && (
                  <div className="LogPosts__error">
                    Couldn't load this log's posts. Please check your connection and reload.
                  </div>
                )}
                {ready && (
                  <>
                    {isFutureGroup && (
                      <div className="LogPosts">
                        <div className="LogPosts__posts">
                          <div className="LogPosts__error">This group log has not begun yet!</div>
                        </div>
                      </div>
                    )}
                    {!isFutureGroup && displaySummary && (
                      <LogsSummary
                        group={group}
                        groupMembers={members}
                        logPosts={logPostRes.posts}
                        isLoading={logPostRes.isLoading}
                        isClosed={isReadOnly}
                      />
                    )}
                    {!isFutureGroup && !displaySummary && (displayAll || displayUser) && (
                      <ActiveLog
                        group={group}
                        groupId={groupId}
                        groupMembers={members}
                        logPosts={
                          displayAll
                            ? logPostRes.posts
                            : logPostRes.posts.filter((post) => post.author.id == displayUser?.id)
                        }
                        displayAll={displayAll}
                        displayUser={displayUser}
                        userId={displayUser?.userId}
                        isCreateNewEntry={isCreateNewEntry}
                        isCreateNewEntrySet={isCreateNewEntrySet}
                        isMyLog={isActiveLogMyLog}
                        isReadOnly={isReadOnly}
                        isPostingClosed={isPostingClosed}
                        isSpectator={isSpectator}
                        hasMorePosts={logPostRes.hasMore}
                        isLoadingMorePosts={logPostRes.isLoadingMore}
                        onLoadMorePosts={logPostRes.loadMore}
                        postFocus={postFocus}
                      />
                    )}
                  </>
                )}
              </div>

              {/* The comments column: the open post's thread is portalled in here. */}
              {wide && <div ref={setAside} className="Group__aside" />}
            </div>
          </div>
        </CommentsAsideContext.Provider>
        {!isSpectator && groupId && (
          <LogActionsModal
            isOpen={showManageModal}
            onClose={() => setShowManageModal(false)}
            logId={groupId}
            logTitle={group.title}
            kind="social"
            creatorUid={creatorUid(group, "social")}
          />
        )}
        <Modal isOpen={showInviteModal} onClose={() => setShowInviteModal(false)}>
          <Modal.Header title={"Invite"}>Invite</Modal.Header>
          <Modal.Body>
            {groupId && showInviteModal && (
              <InviteFriends
                logId={groupId}
                logKind="social"
                memberIds={parseReferenceArray(group.members ?? []).map((ref) => ref.id)}
                spotsLeft={(group.max_participants ?? 0) - (group.members?.length ?? 0)}
              />
            )}
            <h4>or share a link</h4>
            <p>
              Send the following URL to those you want to invite to participate in this log group.
            </p>
            <p>Do not share the group URL with anyone you do not want participating!</p>
            <CopyTextArea value={shareUrl(`/g/${groupId}/invite`)} shareContent="log_invite" />
            <ShareLinkButton
              title={`Join ${group.title} on moneylogs`}
              url={shareUrl(`/g/${groupId}/invite`)}
            />
          </Modal.Body>
          <Modal.Actions>
            <Modal.CancelButton text="Close" />
          </Modal.Actions>
        </Modal>
        {!isPostingClosed && endingSoon && (showEndWarningModal || neverViewedWarningModal) && (
          <Modal isOpen={showEndWarningModal} onClose={() => setShowEndWarningModal(false)}>
            <Modal.Header title={"Warning"}>Warning</Modal.Header>
            <Modal.Body>
              <p>This moneylog group is ending soon!</p>
              <p>
                Your posting window closes at <strong>{formatDateTime(displayEnd)}</strong>.
              </p>
              <p>You can still read and comment for a period after that.</p>
            </Modal.Body>
            <Modal.Actions>
              <Modal.ConfirmButton
                onClick={() => {
                  storage.set(agreeWarningKey(groupId), "1");
                }}
                text="OK"
              />
            </Modal.Actions>
          </Modal>
        )}
      </MemberProfilesContext.Provider>
    </MemberNamesContext.Provider>
  );
};
