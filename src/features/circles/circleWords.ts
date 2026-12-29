import type { Circle, CircleMember, CircleRhythm } from "@/types/circle";
import type { GoalPeriod } from "@/types/goal";
import dayjs from "@/utils/configuredDayjs";
import { OUTCOME_WORDS } from "@/utils/goals";
import { circleMemberState } from "../../../functions/src/circlePlan";

/** ISO weekdays 1–7, Monday first. */
export const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
const WEEKDAY_NAMES = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;

/** "every day" / "sundays". */
export const rhythmLabel = (rhythm: CircleRhythm, weekday?: number | null) =>
  rhythm === "daily" ? "every day" : `${WEEKDAY_NAMES[((weekday ?? 7) - 1 + 7) % 7]}s`;

/** The question on the check-in card, by rhythm. */
export const checkInQuestion = (rhythm: CircleRhythm) =>
  rhythm === "daily" ? "how's it going today?" : "how's the week going?";

const STATE_WORDS = { onTrack: "on track", ahead: "ahead of pace", over: "over" } as const;

/**
 * What the others read of a member: on track / ahead of pace / over while the circle
 * runs, how it came out once their goal has closed, or nothing yet without a share.
 */
export const memberStanding = (
  member: Pick<CircleMember, "share" | "outcome">,
  period: GoalPeriod,
  today: string,
): { pct: number | null; words: string; over: boolean } => {
  if (member.outcome) {
    return {
      pct: member.share,
      words: OUTCOME_WORDS[member.outcome] ?? member.outcome,
      over: member.outcome === "missed",
    };
  }
  if (today < period.start) return { pct: null, words: startsIn(period, today), over: false };
  if (member.share === null || member.share === undefined) {
    return { pct: null, words: "no limit yet", over: false };
  }
  const state = circleMemberState(member.share, period, today);
  return { pct: member.share, words: STATE_WORDS[state], over: state === "over" };
};

/** "starts tomorrow" / "starts in 4 days", for a circle that hasn't begun. */
export const startsIn = (period: GoalPeriod, today: string) => {
  const days = dayjs(period.start).diff(today, "day");
  return days <= 0 ? "starts today" : days === 1 ? "starts tomorrow" : `starts in ${days} days`;
};

/** A circle's phase in the viewer's day. */
export const circlePhase = (period: GoalPeriod, today: string) =>
  today < period.start ? "upcoming" : today > period.end ? "ended" : "running";

/** Running and upcoming circles first, ending soonest; then ended ones, latest first. */
export const arrangeCircles = (circles: ReadonlyArray<Circle>, today: string) => {
  const open = circles
    .filter((c) => c.period.end >= today)
    .sort((a, b) => a.period.end.localeCompare(b.period.end) || a.title.localeCompare(b.title));
  const ended = circles
    .filter((c) => c.period.end < today)
    .sort((a, b) => b.period.end.localeCompare(a.period.end));
  return { open, ended };
};
