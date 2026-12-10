import { useState } from "react";
import { storage } from "@/platform";
import { track } from "@/utils/analytics";

/** Set when this device leaves loans and paybacks out of the stats graphs (unset: they're in). */
export const HIDE_PAYMENTS_KEY = "ML__stats_hide_payments";

/**
 * Whether the stats graphs include payments (split costs: loans and paybacks): a
 * per-viewer convenience like fixed costs (useChartFixed), shared by every stats view.
 */
export const useChartPayments = () => {
  const [shown, setShown] = useState(() => storage.get(HIDE_PAYMENTS_KEY) !== "1");
  const pick = (next: boolean) => {
    if (next === shown) return;
    setShown(next);
    if (next) storage.remove(HIDE_PAYMENTS_KEY);
    else storage.set(HIDE_PAYMENTS_KEY, "1");
    track("stats_payments", { shown: next });
  };
  return [shown, pick] as const;
};
