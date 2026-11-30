import { ReactNode } from "react";

import { useHoverTip } from "@/hooks/useHoverTip";
import { HoverTipPanel } from "./HelpTip";

type HintButtonProps = {
  className?: string;
  /** Says why it can't be used yet, and when it can: shown on hover, focus or tap. */
  hint: ReactNode;
  children: ReactNode;
};

/**
 * A choice that isn't open yet (a social log's summary before the log ends). It looks
 * disabled but stays reachable, so hovering, focusing or tapping it explains why
 * instead of doing nothing. Screen readers hear it as disabled, then the hint.
 */
export const HintButton = ({ className, hint, children }: HintButtonProps) => {
  const tip = useHoverTip();
  return (
    <>
      <button type="button" className={className} aria-disabled="true" {...tip.triggerProps}>
        {children}
      </button>
      <HoverTipPanel tip={tip}>{hint}</HoverTipPanel>
    </>
  );
};

export default HintButton;
