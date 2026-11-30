import { KeyboardEvent, PointerEvent, useId, useState } from "react";

import { isMousePointer, useHoverIntent } from "@/hooks/useHoverIntent";

/**
 * A tooltip's open state and its trigger's handlers: opens on hover (after a beat), on
 * keyboard focus and on tap; closes on leave, blur (tapping away) or Escape. Spread
 * `triggerProps` on the button and render the panel with `anchor`, `open` and `id`.
 */
export const useHoverTip = () => {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const { openAfterDelay, cancelOpen } = useHoverIntent();
  const id = useId();

  const close = () => {
    cancelOpen();
    setOpen(false);
  };

  const triggerProps = {
    ref: setAnchor,
    "aria-describedby": open ? id : undefined,
    onPointerEnter: (e: PointerEvent) => isMousePointer(e) && openAfterDelay(() => setOpen(true)),
    onPointerLeave: (e: PointerEvent) => isMousePointer(e) && close(),
    onFocus: () => setOpen(true),
    onBlur: close,
    // A tap focuses (which opens) then clicks: keep it open. Tapping away blurs it.
    onClick: () => {
      cancelOpen();
      setOpen(true);
    },
    onKeyDown: (e: KeyboardEvent) => e.key === "Escape" && close(),
  };

  return { anchor, open, close, id, triggerProps };
};

export default useHoverTip;
