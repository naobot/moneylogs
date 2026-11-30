import { useState } from "react";
import { LoadingDots } from "@/components/LoadingDots";
import { Link, useLocation } from "react-router-dom";

import Button from "@/components/Button";
import Icon from "@/components/Icon";
import Popover from "@/components/Popover";
import { useCurrentUser } from "@/contexts";
import { isMousePointer, useHoverIntent } from "@/hooks/useHoverIntent";
import { markNotificationRead, useLatestNotifications } from "@/hooks/useNotifications";
import { useNow } from "@/hooks/useNow";
import { AppNotification } from "@/types/notification";
import { unreadBadge } from "@/utils/notificationTypes";
import { NotificationItem } from "./NotificationItem";

import "./notifications.scss";
import { reportError } from "@/utils/reportError";

/** How many the hover pop-up lists before "see all". */
export const POPUP_LIMIT = 6;

/**
 * The nav's bell, its unread count an 11px inverted tab. Clicking goes to /notifications.
 * Hovering with a mouse shows the latest few after a short delay, in an overlay with a
 * black header bar ("notifications", bell · 3) and a "see all" footer. Touch has no
 * hover, so a tap simply navigates.
 */
export const NotificationBell = () => {
  const { user, isUserDocSaved, isLoading: userLoading } = useCurrentUser();
  const userDocId = user?.id;
  // The rules read the user doc to allow this query, so a new account waits for it to save.
  const latest = useLatestNotifications(isUserDocSaved ? userDocId : undefined);
  const { items, unreadCount } = latest;
  // "nothing yet" only once we've actually looked.
  const isLoading = latest.isLoading || userLoading || (!!userDocId && !isUserDocSaved);
  const { pathname } = useLocation();

  const now = useNow();

  const [anchor, setAnchor] = useState<HTMLSpanElement | null>(null);
  // The path the pop-up was opened on: navigating anywhere (including through the
  // pop-up) closes it, without an effect to reset it.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const setOpen = (value: boolean) => setOpenOn(value ? pathname : null);
  const { openAfterDelay, cancelOpen, closeAfterDelay, cancelClose } = useHoverIntent();

  const onPage = pathname === "/notifications";
  const badge = unreadBadge(unreadCount);
  const label = unreadCount ? `Notifications, ${badge} unread` : "Notifications";

  const hold = () => {
    cancelClose();
    if (!open && !onPage) openAfterDelay(() => setOpen(true));
  };
  const release = () => {
    cancelOpen();
    closeAfterDelay(() => setOpen(false));
  };

  const openNotification = (n: AppNotification) => {
    setOpen(false);
    if (userDocId) {
      markNotificationRead(userDocId, n).catch((error) =>
        reportError(error, { feature: "notifications", action: "mark_read", level: "warning" }),
      );
    }
  };

  return (
    <>
      <span
        ref={setAnchor}
        className="NotificationBell"
        onPointerEnter={(e) => isMousePointer(e) && hold()}
        onPointerLeave={(e) => isMousePointer(e) && release()}
      >
        <Button
          variant="icon"
          className="MainNav__item--icon"
          to="/notifications"
          icon="bell"
          aria-label={label}
        />
        {badge && (
          <span className="NotificationBell__badge" aria-hidden="true">
            {badge}
          </span>
        )}
      </span>

      <Popover
        anchor={anchor}
        open={open && !onPage}
        onClose={() => setOpen(false)}
        placement="bottom"
        align="end"
        className="NotificationPopup"
        role="dialog"
        aria-label="Latest notifications"
        onPointerEnter={(e) => isMousePointer(e) && cancelClose()}
        onPointerLeave={(e) => isMousePointer(e) && release()}
      >
        <div className="NotificationPopup__head">
          <strong className="NotificationPopup__title">notifications</strong>
          {badge && (
            <span className="NotificationPopup__count" title={`${badge} new`}>
              <Icon type="bell" size={16} />
              {badge}
              <span className="sr-only"> new</span>
            </span>
          )}
        </div>
        {items.length ? (
          <ul className="NotificationPopup__list">
            {items.slice(0, POPUP_LIMIT).map((n) => (
              <li key={n.id}>
                <NotificationItem
                  notification={n}
                  fresh={!n.readAt}
                  onOpen={openNotification}
                  compact
                  now={now.toDate()}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="NotificationPopup__empty">{isLoading ? <LoadingDots /> : "nothing yet"}</p>
        )}
        <Link
          to="/notifications"
          className="NotificationPopup__all"
          aria-label="see all notifications"
          title="see all notifications"
        >
          <Icon type="bell" size={16} />
          all
          <Icon type="caret" size={14} />
        </Link>
      </Popover>
    </>
  );
};
