import { ReactNode } from "react";

import { useHoverTip } from "@/hooks/useHoverTip";
import Icon from "./Icon";
import Popover from "./Popover";

import "./HelpTip.scss";

/**
 * A small "?" that explains the thing beside it. Opens on hover (after a beat), on
 * keyboard focus, and on tap; closes on leave, blur (tapping away) or Escape.
 */
export const HelpTip = ({ label, children }: { label: string; children: ReactNode }) => {
  const tip = useHoverTip();

  return (
    <>
      <button
        type="button"
        className="HelpTip"
        aria-label={label}
        aria-expanded={tip.open}
        {...tip.triggerProps}
      >
        <Icon type="question" size={16} />
      </button>
      <HoverTipPanel tip={tip}>{children}</HoverTipPanel>
    </>
  );
};

/** The note a hover tip opens: a small floating panel, read as a tooltip. */
export const HoverTipPanel = ({
  tip,
  children,
}: {
  tip: Pick<ReturnType<typeof useHoverTip>, "anchor" | "open" | "close" | "id">;
  children: ReactNode;
}) => (
  <Popover
    anchor={tip.anchor}
    open={tip.open}
    onClose={tip.close}
    interactive={false}
    className="HelpTip__panel"
    role="tooltip"
  >
    <p id={tip.id} className="HelpTip__text">
      {children}
    </p>
  </Popover>
);

export default HelpTip;
