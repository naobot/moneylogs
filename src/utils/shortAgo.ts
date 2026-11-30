import type { Dayjs } from "dayjs";
import { formatShortDate } from "./dateFormat";
import type { DisplayPrefs } from "./displayPrefs";

/**
 * When something happened, as short as a list's time column allows (2026-11 audit, S7):
 * "now", "12m", "3h" today; "yesterday"; the weekday ("mon") within the week; else the
 * short date ("24 Nov"). Calendar days are the viewer's: pass both in their timezone.
 */
export const shortAgo = (at: Dayjs, now: Dayjs, prefs?: DisplayPrefs): string => {
  const minutes = Math.max(0, now.diff(at, "minute"));
  if (minutes < 1) return "now";
  const days = now.startOf("day").diff(at.startOf("day"), "day");
  if (days <= 0) return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h`;
  if (days === 1) return "yesterday";
  if (days < 7) return at.format("ddd").toLowerCase();
  return formatShortDate(at, prefs);
};
