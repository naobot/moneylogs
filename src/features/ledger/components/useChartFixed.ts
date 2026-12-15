import { useState } from "react";
import { storage } from "@/platform";
import { track } from "@/utils/analytics";

/** Set when this device puts fixed costs in the stats graphs (unset: they're left out). */
export const SHOW_FIXED_KEY = "ML__stats_show_fixed";

/**
 * The old opt-out key, from when fixed costs were in the graphs by default. Read by
 * nothing now (left out is the default, so a stored "hide" already holds); cleared on
 * the next pick.
 */
const LEGACY_HIDE_FIXED_KEY = "ML__stats_hide_fixed";

/**
 * Whether the stats graphs include fixed costs: opt-in, so rent on the 1st doesn't
 * flatten every other bar unless asked for. A per-viewer convenience, so browser
 * storage, shared by the week, month and quarter/year views.
 */
export const useChartFixed = () => {
  const [shown, setShown] = useState(() => storage.get(SHOW_FIXED_KEY) === "1");
  const pick = (next: boolean) => {
    if (next === shown) return;
    setShown(next);
    if (next) storage.set(SHOW_FIXED_KEY, "1");
    else storage.remove(SHOW_FIXED_KEY);
    storage.remove(LEGACY_HIDE_FIXED_KEY);
    track("stats_fixed", { shown: next });
  };
  return [shown, pick] as const;
};
