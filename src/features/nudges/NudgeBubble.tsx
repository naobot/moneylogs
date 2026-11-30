import { NudgeBadge } from "@/components/Bubble";
import { bubbleClassName } from "@/components/bubbleClassName";
import Popover from "@/components/Popover";

import { nudgeSummary } from "./nudges";
import type { NudgeReader } from "./useNudgeReader";

import "./Nudges.scss";

type NudgeBubbleProps = {
  name: string;
  reader: NudgeReader;
  /**
   * What the bubble hangs from, its tail aimed at it: the friend, face and "!" together, so
   * a press on either counts as on it (not outside, which would close it).
   */
  anchor: HTMLElement | null;
};

/**
 * A friend poked or cheered you: a bouncing "!" (NudgeBadge) over their face. It opens a
 * speech bubble under them with what they sent (useNudgeReader); once it's closed, it's
 * gone for good.
 */
export const NudgeBubble = ({ name, reader, anchor }: NudgeBubbleProps) => (
  <>
    <NudgeBadge
      className="NudgeBubble__alert"
      aria-label={`${name} sent you something`}
      expanded={!!reader.shown}
      onClick={reader.toggle}
    />
    <Popover
      anchor={anchor}
      open={!!reader.shown}
      onClose={reader.close}
      placement="bottom"
      align="start"
      role="dialog"
      aria-label={`From ${name}`}
      className={bubbleClassName({}, "NudgeBubble")}
    >
      <p className="NudgeBubble__text">
        <strong className="keep-case">{name}</strong> {reader.shown && nudgeSummary(reader.shown)}
      </p>
      <button
        type="button"
        className="NudgeBubble__close"
        aria-label="Close"
        onClick={reader.close}
      >
        ×
      </button>
    </Popover>
  </>
);

export default NudgeBubble;
