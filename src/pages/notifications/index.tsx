import { useEffect, useRef, useState } from "react";
import { LoadingDots } from "@/components/LoadingDots";
import { useNavigate, useSearchParams } from "react-router-dom";
import { doc, getDoc } from "firebase/firestore";

import SectionLabel from "@/components/SectionLabel";
import TitleBar from "@/components/TitleBar";
import { useCurrentUser } from "@/contexts";
import {
  markAllNotificationsRead,
  markNotificationRead,
  useNotificationFeed,
} from "@/hooks/useNotifications";
import { useNow } from "@/hooks/useNow";
import { AppNotification } from "@/types/notification";
import { NotificationItem } from "@/features/notifications/NotificationItem";
import { db } from "@/config/firebase-config";
import { notificationHref } from "@/utils/notificationTypes";
import { inAppPath } from "@/utils/inAppPath";

import "@/features/notifications/notifications.scss";
import { reportError } from "@/utils/reportError";

/**
 * Every notification, newest first (2026-11 audit, S7): the striped title bar, then what's
 * new since your last visit (new · 3) and everything earlier, each a section label. Arriving here marks them all read, but whatever was
 * unread on arrival keeps its "new" frame until you leave, so you can still see what
 * changed.
 */
export const Notifications = () => {
  const { user, isUserDocSaved, isLoading: userLoading } = useCurrentUser();
  const userDocId = user?.id;
  // The rules read the user doc to allow this query, so wait until it's saved, as loading.
  const feed = useNotificationFeed(isUserDocSaved ? userDocId : undefined);
  const { items, isError, hasMore, isLoadingMore, loadMore } = feed;
  const isLoading = feed.isLoading || (!!userDocId && !isUserDocSaved) || userLoading;
  const now = useNow().toDate();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const openId = searchParams.get("open");
  const then = inAppPath(searchParams.get("then"));

  // A tapped push lands here with ?open=<id>: follow that notification's own link, the
  // same one its row in the list opens, and mark it read on the way.
  useEffect(() => {
    if (!userDocId || !openId) return;
    const run = { cancelled: false };
    void getDoc(doc(db, "users", userDocId, "notifications", openId))
      .then((snap) => {
        if (run.cancelled) return;
        if (!snap.exists()) {
          void navigate(then ?? "/notifications", { replace: true });
          return;
        }
        const n = {
          id: snap.id,
          ...snap.data({ serverTimestamps: "estimate" }),
        } as AppNotification;
        markNotificationRead(userDocId, n).catch(() => {});
        void navigate(notificationHref(n), { replace: true });
      })
      .catch(() => {
        if (!run.cancelled) void navigate("/notifications", { replace: true });
      });
    return () => {
      run.cancelled = true;
    };
  }, [userDocId, openId, then, navigate]);

  const [freshIds, setFreshIds] = useState<Set<string>>(() => new Set());
  const markedFor = useRef<string>();

  useEffect(() => {
    if (!userDocId || isLoading) return;
    // Anything that arrives while the page is open counts as new too.
    const unread = items.filter((n) => !n.readAt).map((n) => n.id);
    if (!unread.length) return;
    setFreshIds((prev) => new Set([...prev, ...unread]));
    if (markedFor.current === unread.join()) return;
    markedFor.current = unread.join();
    markAllNotificationsRead(userDocId).catch((error) =>
      reportError(error, { feature: "notifications", action: "mark_all_read", level: "warning" }),
    );
  }, [userDocId, isLoading, items]);

  const openNotification = (n: AppNotification) => {
    if (userDocId) markNotificationRead(userDocId, n).catch(() => {});
  };

  const isFresh = (n: AppNotification) => !n.readAt || freshIds.has(n.id);
  const fresh = items.filter(isFresh);
  const earlier = items.filter((n) => !isFresh(n));
  const list = (shown: AppNotification[]) => (
    <ul className="Notifications__list">
      {shown.map((n) => (
        <li key={n.id}>
          <NotificationItem
            notification={n}
            fresh={isFresh(n)}
            onOpen={openNotification}
            now={now}
          />
        </li>
      ))}
    </ul>
  );

  return (
    <div className="Notifications">
      <TitleBar title="notifications" />

      {isLoading && (
        <p className="Notifications__status">
          loading
          <LoadingDots label="" />
        </p>
      )}
      {isError && <p className="Notifications__status">couldn't load notifications.</p>}
      {!isLoading && !isError && !items.length && (
        <p className="Notifications__status">
          nothing yet. Comments, reactions, log updates and budget alerts will show up here.
        </p>
      )}

      {fresh.length > 0 && (
        <section className="Notifications__section" aria-labelledby="notifications-new">
          <SectionLabel id="notifications-new" aside={fresh.length.toLocaleString()}>
            new
          </SectionLabel>
          {list(fresh)}
        </section>
      )}

      {earlier.length > 0 && (
        <section className="Notifications__section" aria-labelledby="notifications-earlier">
          <SectionLabel id="notifications-earlier">earlier</SectionLabel>
          {list(earlier)}
        </section>
      )}

      {hasMore && (
        <button
          type="button"
          className="Notifications__more"
          disabled={isLoadingMore}
          onClick={() => {
            loadMore().catch((error) =>
              reportError(error, { feature: "notifications", action: "load_more" }),
            );
          }}
        >
          {isLoadingMore ? <LoadingDots label="loading" /> : "load older"}
        </button>
      )}
    </div>
  );
};
