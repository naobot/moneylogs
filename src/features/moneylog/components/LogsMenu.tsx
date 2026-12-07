import { Fragment, useMemo, useEffect, useState } from "react";
import {
  DndContext,
  DragEndEvent,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

import { LogPost } from "@/types/user";
import { useCurrentUser } from "@/contexts";
import { UserData } from "@/hooks/useGetUserInfo";
import { FullUserData } from "@/hooks/useGetGroupUsers";

import { applyMemberOrder } from "@/utils/memberOrder";
import { memberHasUnreadPosts, postHasUnreadComments } from "@/utils/unread";
import { shouldShowCommentBadge, shouldShowPostBell } from "./navBadges";
import useDragReorderEnabled from "@/hooks/useDragReorderEnabled";
import Avatar from "@/components/Avatar";
import ProfilePeek from "@/features/profile/ProfilePeek";
import Icon from "@/components/Icon";
import SectionLabel from "@/components/SectionLabel";

import cx from "classnames";
import { storage } from "@/platform";

type LogMember = FullUserData;
type SerializedMember = LogMember & { hasUnreadPosts: boolean };

interface LogsMenuProps {
  displaySummary: boolean;
  displayAll: boolean;
  displayUser?: UserData | null;
  logMembers: LogMember[];
  logPosts: Array<LogPost>;
  /** A member's log, or with no member, everyone (the digest). */
  onChangeUser: (user?: unknown) => void;
  groupId: string;
  /**
   * strip (phones): "all" then each member as a 40px avatar button, names under them.
   * list (medium and wide): a "members" section of rows in the sidebar, reorderable.
   */
  layout?: "strip" | "list";
  /** The log's places, for the list's "4 of 6". */
  maxMembers?: number;
  // How many member profiles are still streaming in (group member count minus the
  // profiles loaded so far). On a slow connection the list can render with just the
  // current user — this renders skeleton rows so it's clearly still loading.
  loadingMemberCount?: number;
}

const MEMBER_ORDER_KEY = (groupId: string) => `ML__${groupId}__memberOrder`;

// Cap skeleton rows so a transiently large count can't blow out the layout.
const MAX_MEMBER_SKELETONS = 8;

/**
 * Whose posts the social log shows (2026-11 audit, S4). Your own log first, then the
 * order you dragged them into. A member with something new keeps the 4px fresh frame,
 * the only heavy frame on screen, and a tag: the bell for new posts, or a speech bubble
 * for new comments.
 */
const LogsMenu = ({
  displaySummary = false,
  displayAll = false,
  displayUser = null,
  logMembers,
  logPosts,
  onChangeUser,
  groupId,
  layout = "list",
  maxMembers,
  loadingMemberCount = 0,
}: LogsMenuProps) => {
  const { user } = useCurrentUser();

  const dragEnabled = useDragReorderEnabled() && layout === "list";

  const [orderedIds, setOrderedIds] = useState<string[]>([]);

  useEffect(() => {
    const saved = storage.getJSON(MEMBER_ORDER_KEY(groupId));
    setOrderedIds(Array.isArray(saved) ? saved : []);
  }, [groupId]);

  const isSpectator = useMemo(() => {
    if (!user?.id) return true;
    return !logMembers?.some((m) => m.id === user.id);
  }, [user?.id, logMembers]);

  const serializedMembers = useMemo(() => {
    if (!logMembers) return [];

    return logMembers.map((member) => {
      if (isSpectator || !user?.id || user?.viewTracking === undefined) {
        return { ...member, hasUnreadPosts: false };
      }
      const hasUnreadPosts = memberHasUnreadPosts({
        member,
        viewTracking: user.viewTracking,
        groupId,
      });

      return { ...member, hasUnreadPosts };
    });
  }, [isSpectator, user?.viewTracking, logMembers, groupId, user?.id]);

  const orderedMembers = useMemo(
    () => applyMemberOrder(serializedMembers, orderedIds, user?.id),
    [serializedMembers, orderedIds, user?.id],
  );

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  );

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const oldIndex = orderedMembers.findIndex((m) => m.id === active.id);
    const newIndex = orderedMembers.findIndex((m) => m.id === over.id);
    const reordered = arrayMove(orderedMembers, oldIndex, newIndex);
    const newIds = reordered.map((m) => m.id);
    setOrderedIds(newIds);
    storage.setJSON(MEMBER_ORDER_KEY(groupId), newIds);
  };

  const everyoneActive = displayAll && !displaySummary;

  const skeletonCount = Math.min(Math.max(0, loadingMemberCount), MAX_MEMBER_SKELETONS);

  const memberButton = (member: SerializedMember) => (
    <LogsMenuMember
      layout={layout}
      displayAll={displayAll}
      displaySummary={displaySummary}
      logPosts={logPosts.filter((post) => post.author.id == member.id)}
      member={member}
      displayUser={displayUser}
      user={user}
      onChangeUser={onChangeUser}
      isSpectator={isSpectator}
      showDragHandle={dragEnabled}
    />
  );

  const skeletons = skeletonCount > 0 && (
    <>
      {Array.from({ length: skeletonCount }).map((_, i) => (
        <div
          key={`member-skeleton-${i}`}
          className="LogsMenu__item LogsMenu__item--skeleton"
          aria-hidden="true"
        >
          <span className="LogsMenu__face" />
          <div className="LogsMenu__skeleton-bar" />
        </div>
      ))}
      <span className="sr-only" role="status">
        Loading members…
      </span>
    </>
  );

  if (layout === "strip") {
    return (
      <div
        role="group"
        aria-label="Show posts from"
        className="LogsMenu LogsMenu--strip"
        aria-busy={skeletonCount > 0}
      >
        <button
          type="button"
          className="LogsMenu__item LogsMenu__item--all"
          aria-pressed={everyoneActive}
          onClick={() => onChangeUser()}
        >
          <span className="LogsMenu__face">all</span>
          <span className="LogsMenu__item__name">
            <span className="LogsMenu__item__title">everyone</span>
          </span>
        </button>
        {orderedMembers.map((member) => (
          <Fragment key={member.id}>{memberButton(member)}</Fragment>
        ))}
        {skeletons}
      </div>
    );
  }

  return (
    <section className="LogsMenu LogsMenu--list" aria-label="Members" aria-busy={skeletonCount > 0}>
      <SectionLabel
        as="h2"
        aside={
          maxMembers
            ? `${logMembers.length + Math.max(0, loadingMemberCount)} of ${maxMembers}`
            : undefined
        }
      >
        members
      </SectionLabel>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext
          items={orderedMembers.map((m) => m.id)}
          strategy={verticalListSortingStrategy}
        >
          <div className="LogsMenu__rows">
            {/* Everyone's posts first, as on the phone strip: the way back from a member's log. */}
            <button
              type="button"
              className={cx("LogsMenu__item LogsMenu__item--list LogsMenu__item--all", {
                "LogsMenu__item--active": everyoneActive,
              })}
              aria-pressed={everyoneActive}
              onClick={() => onChangeUser()}
            >
              <span className="LogsMenu__face">all</span>
              <span className="LogsMenu__item__name">
                <span className="LogsMenu__item__title">everyone</span>
              </span>
            </button>
            {orderedMembers.map((member) => (
              <SortableMemberItem key={member.id} id={member.id} disabled={!dragEnabled}>
                {memberButton(member)}
              </SortableMemberItem>
            ))}
            {skeletons}
          </div>
        </SortableContext>
      </DndContext>
    </section>
  );
};

const SortableMemberItem = ({
  id,
  disabled,
  children,
}: {
  id: string;
  disabled: boolean;
  children: React.ReactNode;
}) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
    disabled,
  });
  return (
    <div
      ref={setNodeRef}
      className={cx("LogsMenu__sortable-item", {
        "LogsMenu__sortable-item--dragging": isDragging,
        "LogsMenu__sortable-item--static": disabled,
      })}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      // Only a drag source when reordering is on; otherwise the row is just its button
      // (the sortable's own role="button" would wrap one button in another).
      {...(disabled ? {} : { ...attributes, ...listeners })}
    >
      {children}
    </div>
  );
};

type LogsMenuMemberProps = {
  layout: "strip" | "list";
  displayAll: boolean;
  displaySummary: boolean;
  member: SerializedMember;
  logPosts: LogPost[];
  displayUser: UserData | null | undefined;
  user: UserData | undefined;
  onChangeUser: (user?: unknown) => void;
  isSpectator: boolean;
  showDragHandle: boolean;
};

/** One member: their avatar (framed 4px when there's something new), name and tag. */
const LogsMenuMember = ({
  layout,
  displayAll,
  displaySummary,
  member,
  logPosts,
  displayUser,
  user,
  onChangeUser,
  isSpectator,
  showDragHandle,
}: LogsMenuMemberProps) => {
  const hasUnreadComments = useMemo(() => {
    if (isSpectator) return false;

    // Includes your own log: the author is auto-subscribed to their posts, so new
    // comments on your posts surface here too (the post bell, handled separately,
    // still never shows for your own log).
    return (logPosts || []).some((post) => postHasUnreadComments(post, user));
  }, [isSpectator, logPosts, user, member.id]);

  const isOwnItem = member?.id === user?.id;
  // You're actively viewing this member's single log (not the digest or summary), so
  // suppress its badges since you're already looking at it. In digest/summary mode
  // displayUser may still point at you, so those must not count as "viewing" — otherwise
  // your own item never shows its speech badge on the default digest view.
  const isViewingThisMember = !displaySummary && !displayAll && displayUser?.id === member?.id;

  const badgeInput = {
    isSpectator,
    isOwnItem,
    isViewingThisMember,
    memberHasUnreadPosts: member.hasUnreadPosts,
  };
  // At most one: the post bell wins for other members (see navBadges).
  const badge = shouldShowPostBell(badgeInput)
    ? { icon: "notification" as const, label: "new posts" }
    : shouldShowCommentBadge({ ...badgeInput, hasUnreadComments })
      ? { icon: "speech" as const, label: "new comments" }
      : null;

  return (
    <button
      type="button"
      className={cx("LogsMenu__item", `LogsMenu__item--${layout}`, {
        "LogsMenu__item--active": isViewingThisMember,
        "LogsMenu__item--fresh": badge,
      })}
      aria-pressed={isViewingThisMember}
      title={member?.displayName}
      onClick={() => onChangeUser(member)}
    >
      {showDragHandle && (
        <span className="LogsMenu__item__dragHandle" aria-hidden="true">
          ⣿
        </span>
      )}
      <span className="LogsMenu__face">
        <ProfilePeek userDocId={member?.id} name={member?.displayName}>
          <Avatar avatar={member?.avatar ?? null} name={member?.displayName} />
        </ProfilePeek>
      </span>
      <span className="LogsMenu__item__name">
        <span className="LogsMenu__item__title keep-case">{member?.displayName}</span>
        {badge ? (
          <span className="LogsMenu__item__badge">
            <Icon type={badge.icon} size={14} fill="white" />
            <span className="sr-only">{badge.label}</span>
          </span>
        ) : (
          isOwnItem && layout === "list" && <span className="LogsMenu__item__you">you</span>
        )}
      </span>
    </button>
  );
};

export default LogsMenu;
