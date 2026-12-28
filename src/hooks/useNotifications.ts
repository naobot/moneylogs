import { useCallback, useEffect, useState } from "react";
import {
  collection,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  QueryDocumentSnapshot,
  serverTimestamp,
  startAfter,
  where,
  writeBatch,
  doc,
  setDoc,
} from "firebase/firestore";
import { db } from "@/config/firebase-config";
import { AppNotification, LogKind } from "@/types/notification";
import { countUnread, LATEST_NOTIFICATIONS_LIMIT } from "@/utils/notificationTypes";
import { useFirebaseCollection } from "./useFirebase";
import { reportError } from "@/utils/reportError";
import { useBlocks } from "@/features/moderation/useBlocks";
import { withoutBlockedActors } from "@/features/moderation/blockFilter";

const notificationsOf = (userDocId: string) => collection(db, "users", userDocId, "notifications");

// The estimate fills in createdAt while a client write is still pending.
const toNotification = (d: QueryDocumentSnapshot): AppNotification =>
  ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }) as AppNotification;

/**
 * The latest notifications, live. The unread count comes from this same window rather
 * than a `readAt == null` query. That avoids a composite index, and a badge reading
 * "9+" doesn't need an exact total. Anything from someone you've blocked is left out
 * (the server stops new ones; this hides what came before).
 */
export const useLatestNotifications = (userDocId: string | undefined) => {
  const blocks = useBlocks();
  const result = useFirebaseCollection<AppNotification>({
    queryBuilder: () =>
      userDocId
        ? query(
            notificationsOf(userDocId),
            orderBy("createdAt", "desc"),
            limit(LATEST_NOTIFICATIONS_LIMIT),
          )
        : null,
    dataTransformer: (docs) => docs.map(toNotification),
    dependencies: [userDocId],
    enabled: !!userDocId,
  });

  useEffect(() => {
    if (result.isError)
      reportError(result.error, { feature: "notifications", action: "load_latest" });
  }, [result.isError, result.error]);

  const all = userDocId ? result.data : [];
  const items = withoutBlockedActors(all, blocks.has);
  return {
    items,
    /** The whole window, blocked people included: what paging counts from. */
    window: all,
    unreadCount: countUnread(items),
    isLoading: !!userDocId && !result.isSuccess && !result.isError,
    isError: result.isError,
  };
};

const OLDER_PAGE_SIZE = 20;
const NONE: AppNotification[] = [];

/**
 * The /notifications feed. The newest page is the live window from
 * useLatestNotifications; older pages are fetched once, on demand, after it.
 */
export const useNotificationFeed = (userDocId: string | undefined) => {
  const latest = useLatestNotifications(userDocId);
  const blocks = useBlocks();
  // Older pages belong to the user they were fetched for, so switching accounts starts
  // over without an effect to reset them.
  const [olderState, setOlderState] = useState<{
    userDocId?: string;
    items: AppNotification[];
    exhausted: boolean;
  }>({ items: [], exhausted: false });
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const own = olderState.userDocId === userDocId;
  const older = own ? olderState.items : NONE;
  const olderExhausted = own && olderState.exhausted;

  const latestFull = latest.window.length >= LATEST_NOTIFICATIONS_LIMIT;
  const hasMore = latestFull && !olderExhausted;

  const loadMore = useCallback(async () => {
    if (!userDocId || isLoadingMore) return;
    const last = older[older.length - 1] ?? latest.window[latest.window.length - 1];
    if (!last) return;
    setIsLoadingMore(true);
    try {
      const snapshot = await getDocs(
        query(
          notificationsOf(userDocId),
          orderBy("createdAt", "desc"),
          startAfter(last.createdAt),
          limit(OLDER_PAGE_SIZE),
        ),
      );
      const page = snapshot.docs.map(toNotification);
      setOlderState((prev) => {
        const kept = prev.userDocId === userDocId ? prev.items : [];
        // A new notification shifts the live window, so drop anything already shown.
        const seen = new Set(kept.map((n) => n.id));
        return {
          userDocId,
          items: [...kept, ...page.filter((n) => !seen.has(n.id))],
          exhausted: page.length < OLDER_PAGE_SIZE,
        };
      });
    } finally {
      setIsLoadingMore(false);
    }
  }, [userDocId, isLoadingMore, older, latest.window]);

  const latestIds = new Set(latest.items.map((n) => n.id));
  const items = [
    ...latest.items,
    ...withoutBlockedActors(older, blocks.has).filter((n) => !latestIds.has(n.id)),
  ];

  return {
    items,
    unreadCount: latest.unreadCount,
    isLoading: latest.isLoading,
    isError: latest.isError,
    hasMore,
    isLoadingMore,
    loadMore,
  };
};

const BATCH_LIMIT = 500;

const stampRead = async (userDocId: string, ids: string[]) => {
  for (let i = 0; i < ids.length; i += BATCH_LIMIT) {
    const batch = writeBatch(db);
    for (const id of ids.slice(i, i + BATCH_LIMIT)) {
      batch.update(doc(db, "users", userDocId, "notifications", id), {
        readAt: serverTimestamp(),
      });
    }
    await batch.commit();
  }
};

export const markNotificationRead = (userDocId: string, notification: AppNotification) =>
  notification.readAt ? Promise.resolve() : stampRead(userDocId, [notification.id]);

/**
 * Marks every unread notification read, including ones older than any loaded page.
 * A single equality filter needs no composite index.
 */
export const markAllNotificationsRead = async (userDocId: string) => {
  const unread = await getDocs(query(notificationsOf(userDocId), where("readAt", "==", null)));
  await stampRead(
    userDocId,
    unread.docs.map((d) => d.id),
  );
};

const CIRCLE_READ_TYPES = new Set(["circle_message", "circle_checkin_due"]);

/**
 * While a circle is open (and the tab in view), its talk and check-in notes are read as
 * they arrive: watched in the inbox itself, so a note updated in place is caught too, and
 * the next message once you've gone is a fresh (pushed) note. By circle only, then type
 * here: no composite index for one more inbox query.
 */
export const useReadCircleNotes = (userDocId: string | undefined, circleId: string) => {
  useEffect(() => {
    if (!userDocId) return;
    let unread: string[] = [];
    const stamp = () => {
      if (!unread.length || document.visibilityState !== "visible") return;
      const ids = unread;
      unread = [];
      stampRead(userDocId, ids).catch((err) =>
        reportError(err, { feature: "circles", action: "mark_read", level: "warning" }),
      );
    };
    const stop = onSnapshot(
      query(notificationsOf(userDocId), where("groupId", "==", circleId)),
      (snap) => {
        unread = snap.docs
          .filter((d) => d.get("readAt") == null && CIRCLE_READ_TYPES.has(d.get("type")))
          .map((d) => d.id);
        stamp();
      },
      (err) => reportError(err, { feature: "circles", action: "mark_read", level: "warning" }),
    );
    document.addEventListener("visibilitychange", stamp);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", stamp);
    };
  }, [userDocId, circleId]);
};

export type SelfNotificationType = "log_created" | "log_joined";

/** One per log and type: rejoining a log you left doesn't stack up duplicates. */
export const selfNotificationId = (type: SelfNotificationType, groupId: string) =>
  `${type}_${groupId}`;

/** The fields of a notification the user's own action produced (timestamps aside). */
export const buildSelfNotification = (args: {
  type: SelfNotificationType;
  groupId: string;
  groupName: string;
  logKind: LogKind;
}) => ({
  type: args.type,
  groupId: args.groupId,
  groupName: args.groupName,
  logKind: args.logKind,
});

/**
 * Notify the user of something they just did themselves: starting or joining a log.
 * The rules allow a client to create only these types, in its own inbox. This is best
 * effort and never throws, so it can't fail the action it reports. If the notification
 * already exists (rejoining a log), the rules reject the overwrite and it's skipped.
 */
export const writeSelfNotification = async (args: {
  userDocId: string;
  type: SelfNotificationType;
  groupId: string;
  groupName: string;
  logKind: LogKind;
}) => {
  try {
    await setDoc(
      doc(
        db,
        "users",
        args.userDocId,
        "notifications",
        selfNotificationId(args.type, args.groupId),
      ),
      { ...buildSelfNotification(args), createdAt: serverTimestamp(), readAt: null },
    );
  } catch (error) {
    // Rejoining a log: the rules reject overwriting the existing notification. Expected.
    if ((error as { code?: string })?.code === "permission-denied") return;
    reportError(error, {
      feature: "notifications",
      action: "write_self_notification",
      level: "warning",
      tags: { type: args.type },
    });
  }
};
