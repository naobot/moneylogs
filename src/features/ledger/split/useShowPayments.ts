import { useCallback, useSyncExternalStore } from "react";
import { storage } from "@/platform";
import { track } from "@/utils/analytics";
import { showPaymentsKey } from "@/utils/split";

const EVENT = "ml-show-payments";
const subscribe = (onChange: () => void) => {
  window.addEventListener(EVENT, onChange);
  return () => window.removeEventListener(EVENT, onChange);
};

/**
 * Whether a log's entries list shows payments (loans and paybacks): on unless this device
 * hid them for this log. Shared by the title bar's switch and the list.
 */
export const useShowPayments = (ledgerId: string) => {
  const key = showPaymentsKey(ledgerId);
  const shown = useSyncExternalStore(subscribe, () => storage.get(key) !== "0");
  const set = useCallback(
    (next: boolean) => {
      if (next) storage.remove(key);
      else storage.set(key, "0");
      window.dispatchEvent(new Event(EVENT));
      track("payments_visibility", { shown: next });
    },
    [key],
  );
  return [shown, set] as const;
};
