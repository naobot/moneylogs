import { FocusEvent, KeyboardEvent, PointerEvent, useId, useState } from "react";

import { isMousePointer, useHoverIntent } from "@/hooks/useHoverIntent";

/**
 * A tooltip's open state and its trigger's handlers: opens on hover (after a beat), on
 * keyboard focus and on tap; closes on leave, blur (tapping away) or Escape. Spread
 * `triggerProps` on the button and render the panel with `anchor`, `open` and `id`.
 *
 * `interactive`: the panel holds a button (HoverTipPanel's `action`). Then it lingers on
 * leave so the pointer can cross to it (spread `panelProps` on the panel), focus moving
 * into it doesn't close it, and Tab from the trigger moves into it.
 */
export const useHoverTip = ({ interactive = false }: { interactive?: boolean } = {}) => {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const { openAfterDelay, cancelOpen, closeAfterDelay, cancelClose } = useHoverIntent();
  const id = useId();

  const close = () => {
    cancelOpen();
    cancelClose();
    setOpen(false);
  };
  /** The panel's own buttons; the panel is portalled, so found by the text's id. */
  const panelButton = () =>
    document.getElementById(id)?.closest(".HelpTip__panel")?.querySelector("button") ?? null;

  const triggerProps = {
    ref: setAnchor,
    "aria-describedby": open ? id : undefined,
    onPointerEnter: (e: PointerEvent) => {
      if (!isMousePointer(e)) return;
      cancelClose();
      openAfterDelay(() => setOpen(true));
    },
    onPointerLeave: (e: PointerEvent) => {
      if (!isMousePointer(e)) return;
      if (!interactive) return close();
      cancelOpen();
      closeAfterDelay(() => setOpen(false));
    },
    onFocus: () => setOpen(true),
    onBlur: (e: FocusEvent) => {
      if (interactive && e.relatedTarget && e.relatedTarget === panelButton()) return;
      close();
    },
    // A tap focuses (which opens) then clicks: keep it open. Tapping away blurs it.
    onClick: () => {
      cancelOpen();
      setOpen(true);
    },
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      if (interactive && open && e.key === "Tab" && !e.shiftKey) {
        const button = panelButton();
        if (!button) return;
        e.preventDefault();
        button.focus();
      }
    },
  };

  /** For an interactive panel: hovering it keeps it open. */
  const panelProps = {
    onPointerEnter: cancelClose,
    onPointerLeave: (e: PointerEvent) => isMousePointer(e) && closeAfterDelay(() => setOpen(false)),
  };

  return { anchor, open, close, id, triggerProps, panelProps };
};

export default useHoverTip;
