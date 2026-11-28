import cx from "classnames";

// Whoever uses the classes gets the styles.
import "./Bubble.scss";

export type BubbleTail = "up" | "left";

/**
 * The classes that make an element a Bubble: for a Popover panel, which then aims the
 * tail at its anchor.
 */
export const bubbleClassName = (
  { tail = "up", inverse = false }: { tail?: BubbleTail; inverse?: boolean },
  className?: string,
) => cx("Bubble", `Bubble--${tail}`, { "Bubble--inverse": inverse }, className);
