import cx from "classnames";
import { ReactNode, useEffect, useId, useRef, useState } from "react";

import { isMousePointer, useHoverIntent } from "@/hooks/useHoverIntent";
import { HoverTipPanel } from "./HelpTip";
import "./TipButton.scss";

/** How long a finger rests on the button before its tip shows instead of the action. */
export const LONG_PRESS_MS = 450;
/** How long a tip shown by a long press stays after the finger lifts, to finish reading. */
const LINGER_MS = 1500;

type TipButtonProps = {
  /** What it does, in a few words: the button's name for screen readers. */
  label: string;
  /** What it does, explained: shown on hover, keyboard focus, or press and hold. */
  tip: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  className?: string;
  children: ReactNode;
};

/**
 * An icon button that explains itself (PR #336 review). Unlike HelpTip, a tap does the
 * action: the tip shows on hover (after a beat), on keyboard focus, or when a finger
 * rests on it, and then that press doesn't count as a tap.
 */
export const TipButton = ({
  label,
  tip,
  onClick,
  disabled,
  className,
  children,
}: TipButtonProps) => {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const { openAfterDelay, cancelOpen } = useHoverIntent();
  const id = useId();
  const pressTimer = useRef<number | undefined>(undefined);
  const lingerTimer = useRef<number | undefined>(undefined);
  // The press that opened the tip: its click mustn't also do the action.
  const longPressed = useRef(false);

  const clearTimers = () => {
    window.clearTimeout(pressTimer.current);
    window.clearTimeout(lingerTimer.current);
  };
  useEffect(() => clearTimers, []);

  const close = () => {
    cancelOpen();
    clearTimers();
    setOpen(false);
  };

  return (
    <>
      <button
        ref={setAnchor}
        type="button"
        className={cx("TipButton", className)}
        aria-label={label}
        aria-describedby={open ? id : undefined}
        disabled={disabled}
        onPointerEnter={(e) => isMousePointer(e) && openAfterDelay(() => setOpen(true))}
        onPointerLeave={(e) => isMousePointer(e) && close()}
        onPointerDown={(e) => {
          if (isMousePointer(e)) return;
          longPressed.current = false;
          clearTimers();
          pressTimer.current = window.setTimeout(() => {
            longPressed.current = true;
            setOpen(true);
          }, LONG_PRESS_MS);
        }}
        onPointerUp={(e) => {
          if (isMousePointer(e)) return;
          window.clearTimeout(pressTimer.current);
          if (longPressed.current) lingerTimer.current = window.setTimeout(close, LINGER_MS);
        }}
        onPointerCancel={() => window.clearTimeout(pressTimer.current)}
        // A long press on Android opens the context menu, on iOS a callout: the tip wins.
        onContextMenu={(e) => e.preventDefault()}
        // Tabbing to it explains it; a tap that focuses it (Android) doesn't.
        onFocus={(e) => e.currentTarget.matches(":focus-visible") && setOpen(true)}
        onBlur={close}
        onKeyDown={(e) => e.key === "Escape" && close()}
        onClick={() => {
          if (longPressed.current) {
            longPressed.current = false;
            return;
          }
          close();
          onClick();
        }}
      >
        {children}
      </button>
      <HoverTipPanel tip={{ anchor, open, close, id }}>{tip}</HoverTipPanel>
    </>
  );
};

export default TipButton;
