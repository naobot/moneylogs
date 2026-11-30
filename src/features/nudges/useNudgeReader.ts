import { useState } from "react";

import { track } from "@/utils/analytics";
import { reportError } from "@/utils/reportError";

import { Nudge } from "./nudges";
import { dismissNudge } from "./nudgeStore";

export type NudgeReader = {
  /** What's open, kept as it was when opened: a new poke arriving meanwhile shows next time. */
  shown: Nudge | null;
  open: () => void;
  /** Close it; once read, it's gone for good. */
  close: () => void;
  toggle: () => void;
};

/**
 * Reading what a friend sent (NudgeBubble): whether its bubble is open, and putting it away.
 * Held by whoever lays out the friend, so the face and the "!" can both open it.
 */
export const useNudgeReader = (nudge: Nudge | undefined): NudgeReader => {
  const [shown, setShown] = useState<Nudge | null>(null);

  const open = () => {
    if (!nudge || shown) return;
    setShown(nudge);
    track("read_nudge");
  };
  const close = () => {
    if (!shown) return;
    setShown(null);
    void dismissNudge(shown).catch((err: unknown) =>
      reportError(err, { feature: "friends", action: "dismiss_nudge", level: "warning" }),
    );
  };

  return { shown, open, close, toggle: () => (shown ? close() : open()) };
};
