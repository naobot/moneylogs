import { wallClockToInstant } from "./logTimeline";
import { isValidZone, nextDay } from "./zones";

/**
 * Days a goal stays open after its last day before it closes. Its result can't change
 * once written, so this is the window for spending logged late: yesterday's coffee
 * added the next morning, members of a shared log in zones behind the owner's, and the
 * month summaries catching up with the last entries.
 */
export const GOAL_GRACE_DAYS = 1;

/**
 * When a goal closes: midnight at the end of the grace day after its last day, in its
 * owner's zone (UTC when the zone is unset or unknown).
 */
export const goalClosesAt = (end: string, timezone?: unknown): number => {
  const zone = typeof timezone === "string" && timezone && isValidZone(timezone) ? timezone : "UTC";
  let day = nextDay(end);
  for (let i = 0; i < GOAL_GRACE_DAYS; i++) day = nextDay(day);
  const wallClock = `${day}T00:00`;
  return wallClockToInstant(wallClock, zone) ?? wallClockToInstant(wallClock, "UTC")!;
};
