import { ReactNode } from "react";
import cx from "classnames";

import Icon from "./Icon";
import "./FreshNotice.scss";

type FreshNoticeProps = {
  /** The news, as a short line: "your budget buddy has something to show you". */
  children: ReactNode;
  onClick: () => void;
  className?: string;
};

/**
 * News waiting for you, as a row that opens it (2026-11 audit): a 1px frame with the 4px
 * fresh left edge, the bouncing warning icon, the line, and a ›. Fresh means waiting for
 * you; once it's been opened, it goes.
 */
export const FreshNotice = ({ children, onClick, className }: FreshNoticeProps) => (
  <button type="button" className={cx("FreshNotice", className)} onClick={onClick}>
    <span className="FreshNotice__mark" aria-hidden="true">
      <Icon type="warning" size={16} />
    </span>
    <span className="FreshNotice__text">{children}</span>
    <span className="FreshNotice__go" aria-hidden="true">
      ›
    </span>
  </button>
);

type FreshCardProps = {
  /** A short heading in the card: "november in review". */
  title?: ReactNode;
  /** The line, and the answers (the main one primary, the other secondary). */
  children: ReactNode;
  className?: string;
  "aria-label"?: string;
};

/**
 * Fresh news that needs an answer (a month review, a friend request) as a card: the same
 * 4px edge, holding its line and its answers.
 */
export const FreshCard = ({
  title,
  children,
  className,
  "aria-label": ariaLabel,
}: FreshCardProps) => (
  <section className={cx("FreshNotice", "FreshNotice--card", className)} aria-label={ariaLabel}>
    {title && <strong className="FreshNotice__title">{title}</strong>}
    {children}
  </section>
);

export default FreshNotice;
