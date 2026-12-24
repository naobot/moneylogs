import { ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * A view's own buttons beside the buddy's "share today" (LedgerShellContext.shareActions):
 * the period's share card and the year in review, near the top where people look for
 * them, not at the end of a long view.
 */
export const ShareActions = ({
  target,
  children,
}: {
  target: HTMLElement | null;
  children: ReactNode;
}) => (target ? createPortal(children, target) : null);

export default ShareActions;
