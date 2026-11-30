import { HTMLAttributes, ReactNode } from "react";
import cx from "classnames";

import { BubbleTail, bubbleClassName } from "./bubbleClassName";
import "./Bubble.scss";

type BubbleProps = HTMLAttributes<HTMLDivElement> & {
  /** Where the speaker is: `up` under the buddy or an avatar, `left` beside a face. */
  tail?: BubbleTail;
  /** Inverted, for something waiting for you (the buddy's find). */
  inverse?: boolean;
};

/**
 * A speech bubble (2026-11 audit): the budget buddy's lines, a friend's nudge, the found
 * line on a knick-knack. Sheet in a 1px frame with rounded corners and a tail aimed at
 * whoever is talking. The text keeps the speaker's own case (add `keep-case`).
 *
 * Floating from its speaker instead, give a Popover the same classes
 * (`bubbleClassName`): it points the tail at its anchor.
 */
export const Bubble = ({ tail = "up", inverse = false, className, ...rest }: BubbleProps) => (
  <div className={bubbleClassName({ tail, inverse }, className)} {...rest} />
);

/** A face (a kaomoji) and the bubble it's saying, tail pointing back at it. */
export const BubbleSpeaker = ({
  face,
  children,
  className,
}: {
  face: ReactNode;
  children: ReactNode;
  className?: string;
}) => (
  <div className={cx("Bubble__speaker", className)}>
    <span className="Bubble__face keep-case" aria-hidden="true">
      {face}
    </span>
    <Bubble tail="left" className="keep-case">
      {children}
    </Bubble>
  </div>
);

type NudgeBadgeProps = {
  /** What's waiting, said in words: the `!` alone means nothing to a screen reader. */
  "aria-label": string;
  onClick: () => void;
  /** The bubble it opens is showing: it stops bouncing. */
  expanded?: boolean;
  className?: string;
};

/**
 * A bold `!` on a filled ink square, on an avatar's corner when a friend has sent
 * something. It bounces gently (not under reduced motion) until it's tapped open.
 */
export const NudgeBadge = ({
  "aria-label": ariaLabel,
  onClick,
  expanded = false,
  className,
}: NudgeBadgeProps) => (
  <button
    type="button"
    className={cx("NudgeBadge", className)}
    aria-label={ariaLabel}
    aria-expanded={expanded}
    onClick={onClick}
  >
    !
  </button>
);

/**
 * The same `!`, drawn inside another control (beside the buddy's face, in its button),
 * so it isn't a button of its own.
 */
export const NudgeMark = ({ className }: { className?: string }) => (
  <span className={cx("NudgeBadge", className)} aria-hidden="true">
    !
  </span>
);

export default Bubble;
