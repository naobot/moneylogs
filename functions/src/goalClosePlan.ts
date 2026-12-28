import { wallClockToInstant } from "./logTimeline";
import { isValidZone, nextDay } from "./zones";

/**
 * When a goal closes: midnight at the start of the day after its last day, in its
 * owner's zone (UTC when the zone is unset or unknown), so the whole last day counts.
 */
export const goalClosesAt = (end: string, timezone?: unknown): number => {
  const zone = typeof timezone === "string" && timezone && isValidZone(timezone) ? timezone : "UTC";
  const wallClock = `${nextDay(end)}T00:00`;
  return wallClockToInstant(wallClock, zone) ?? wallClockToInstant(wallClock, "UTC")!;
};
