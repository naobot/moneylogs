import { useState } from "react";
import { storage } from "@/platform";
import { track } from "@/utils/analytics";

/** Set when this device leaves fixed costs out of the stats graphs (unset: they're in). */
export const HIDE_FIXED_KEY = "ML__stats_hide_fixed";

/**
 * Whether the stats graphs include fixed costs: a per-viewer convenience, so browser
 * storage, shared by the week, month and quarter/year views.
 */
export const useChartFixed = () => {
  const [shown, setShown] = useState(() => storage.get(HIDE_FIXED_KEY) !== "1");
  const pick = (next: boolean) => {
    if (next === shown) return;
    setShown(next);
    if (next) storage.remove(HIDE_FIXED_KEY);
    else storage.set(HIDE_FIXED_KEY, "1");
    track("stats_fixed", { shown: next });
  };
  return [shown, pick] as const;
};
