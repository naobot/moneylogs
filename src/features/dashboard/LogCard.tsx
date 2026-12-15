import { ReactNode } from "react";
import { Link } from "react-router-dom";
import cx from "classnames";

import Icon, { IconType } from "@/components/Icon";

export type LogCardSize = "large" | "small" | "compact";

/** New activity: an icon and a count in the tag, the words for screen readers. */
export type LogCardBadge = { label: string; count: number; icon: IconType };

type LogCardProps = {
  to: string;
  /** Router state passed along with the link, e.g. which auth view to open. */
  state?: unknown;
  title: string;
  size: LogCardSize;
  /** Small label above the title, e.g. "social · day 3 of 7" or "financial · shared". */
  kind?: string;
  /** The card's number: this month's spending. */
  amount?: ReactNode;
  /** Where the number would be, in body type, for a log without one: "ends in 3 days". */
  when?: ReactNode;
  /** One muted fact beside the number: "62% of budget", "4 members". */
  fact?: ReactNode;
  /** A smaller line under the number: the part of it that wasn't fixed costs. */
  everyday?: ReactNode;
  /** A muted line under the number: what was spent in other currencies. */
  also?: ReactNode;
  /** Short facts under the title, one per line (the landing page's sample cards). */
  details?: ReactNode[];
  /** New-activity tag: "3 new posts", or an icon and count. Gives the card its 4px frame. */
  badge?: string | LogCardBadge;
};

/**
 * One log happening now on Home (2026-11 audit, S5): a sheet card with a 1px frame. The
 * kind on top with its new-activity tag, the title, then this month's spend (the one
 * number) with one fact beside it, and under it what of that wasn't fixed costs. A tag means something new since your last visit, and
 * turns the frame to 4px: the loudest thing on the page.
 */
export const LogCard = ({
  to,
  state,
  title,
  size,
  kind,
  amount,
  when,
  fact,
  everyday,
  also,
  details = [],
  badge,
}: LogCardProps) => {
  const badgeLabel = typeof badge === "string" ? badge : badge?.label;
  return (
    <Link
      to={to}
      state={state}
      className={cx("LogCard", `LogCard--${size}`, { "LogCard--fresh": !!badge })}
      aria-label={badgeLabel ? `${title} — ${badgeLabel}` : title}
    >
      {(kind || badge) && (
        <span className="LogCard__top">
          {kind && <span className="LogCard__kind">{kind}</span>}
          {typeof badge === "string" && <span className="LogCard__badge">{badge}</span>}
          {badge && typeof badge !== "string" && (
            <span className="LogCard__badge LogCard__badge--icon" title={badge.label}>
              <Icon type={badge.icon} size={16} fill="white" />
              {badge.count.toLocaleString()}
            </span>
          )}
        </span>
      )}
      <strong className="LogCard__title">{title}</strong>
      {(amount !== undefined || when || fact) && (
        <span className="LogCard__figure">
          {amount !== undefined && <strong className="LogCard__amount">{amount}</strong>}
          {when && <span className="LogCard__when">{when}</span>}
          {fact && <span className="LogCard__fact">{fact}</span>}
        </span>
      )}
      {everyday && <span className="LogCard__everyday">{everyday}</span>}
      {also && <span className="LogCard__also">+ {also}</span>}
      {details.length > 0 && (
        <span className="LogCard__details">
          {details.map((detail, i) => (
            <span key={i}>{detail}</span>
          ))}
        </span>
      )}
    </Link>
  );
};

/**
 * A log that isn't happening now, as a list row: the title, and when it starts or ended
 * at the right. Ended rows sit on dotted separators (dotted = past). A sublog's row hangs
 * under its parent's card: framed, "↳ title" and its month's spending.
 */
export const LogRow = ({
  to,
  state,
  title,
  detail,
  past = false,
  sublog = false,
  badge,
}: {
  to: string;
  /** Router state for the link (the landing page's samples open registration). */
  state?: unknown;
  title: string;
  detail: ReactNode;
  past?: boolean;
  sublog?: boolean;
  /** New activity ("2 new entries"): the 4px frame, and said to screen readers. */
  badge?: string;
}) => (
  <Link
    to={to}
    state={state}
    className={cx("LogRow", {
      "LogRow--past": past,
      "LogRow--sublog": sublog,
      "LogRow--fresh": !!badge,
    })}
    aria-label={badge ? `${title} — ${badge}` : undefined}
  >
    <span className="LogRow__title">
      {sublog && (
        <span className="LogRow__mark" aria-hidden="true">
          ↳
        </span>
      )}
      {title}
    </span>
    <span className="LogRow__detail">{detail}</span>
  </Link>
);

export default LogCard;
