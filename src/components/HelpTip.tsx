import { ReactNode, SyntheticEvent } from "react";

import { useHoverTip } from "@/hooks/useHoverTip";
import Icon from "./Icon";
import Popover from "./Popover";

import "./HelpTip.scss";

/** A link at the end of a tip, e.g. to the slides that explain the thing at length. */
export type HelpTipAction = { text: string; onClick: () => void };

/**
 * A small "?" that explains the thing beside it. Opens on hover (after a beat), on
 * keyboard focus, and on tap; closes on leave, blur (tapping away) or Escape. With an
 * `action`, the tip holds a link and stays open while it's in use.
 */
export const HelpTip = ({
  label,
  action,
  children,
}: {
  label: string;
  action?: HelpTipAction;
  children: ReactNode;
}) => {
  const tip = useHoverTip({ interactive: !!action });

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
      <HoverTipPanel tip={tip} action={action}>
        {children}
      </HoverTipPanel>
    </>
  );
};

// Portalled, but React events still bubble to the trigger's ancestors (a clickable
// entry row, a form): keep the panel's own presses in here.
const stop = (e: SyntheticEvent) => e.stopPropagation();
const keepFocus = (e: SyntheticEvent) => e.preventDefault();

/**
 * The note a hover tip opens: a small floating panel, read as a tooltip. With an
 * `action` it's a small dialog instead, with the link after the note (pass a tip made
 * with `useHoverTip({ interactive: true })`).
 */
export const HoverTipPanel = ({
  tip,
  action,
  children,
}: {
  tip: Pick<ReturnType<typeof useHoverTip>, "anchor" | "open" | "close" | "id"> &
    Partial<Pick<ReturnType<typeof useHoverTip>, "panelProps">>;
  action?: HelpTipAction;
  children: ReactNode;
}) =>
  action ? (
    <Popover
      anchor={tip.anchor}
      open={tip.open}
      onClose={tip.close}
      className="HelpTip__panel"
      role="dialog"
      {...tip.panelProps}
    >
      {/* No focus change on a press, so the "?" keeps focus and doesn't blur the tip
          closed before the link's click lands (Safari never focuses a pressed button). */}
      <div onClick={stop} onPointerDown={stop} onMouseDown={keepFocus}>
        <p id={tip.id} className="HelpTip__text">
          {children}
        </p>
        <button
          type="button"
          className="HelpTip__action"
          onBlur={tip.close}
          onClick={() => {
            tip.close();
            action.onClick();
          }}
        >
          {action.text}
        </button>
      </div>
    </Popover>
  ) : (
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
