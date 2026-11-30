import type { Dayjs } from "dayjs";

/** Where a social log stands for the viewer, by their own posting window. */
export type SocialLogPhase = "upcoming" | "running" | "closing" | "ended";

export const socialLogPhase = ({
  isFuture,
  isPostingClosed,
  isReadOnly,
}: {
  isFuture: boolean;
  isPostingClosed: boolean;
  isReadOnly: boolean;
}): SocialLogPhase =>
  isReadOnly ? "ended" : isPostingClosed ? "closing" : isFuture ? "upcoming" : "running";

/**
 * The status line under a social log's title (2026-11 audit, S4): where the log is in its
 * days, in the viewer's timezone. "day 3 of 7 · ends sun 29 nov" while it runs.
 *
 * `start` and `end` are the viewer's own window; an end on the stroke of midnight belongs
 * to the day before. `formatDay` gives a short weekday date ("Sun 29 Nov"); the line is
 * lowercase. `readyIn` is when the summary opens for everyone ("in 5 hours").
 */
export const socialLogStatus = ({
  phase,
  start,
  end,
  now,
  readyIn,
  formatDay,
}: {
  phase: SocialLogPhase;
  start: Dayjs;
  end: Dayjs;
  now: Dayjs;
  readyIn: string;
  formatDay: (d: Dayjs) => string;
}): string => {
  const lastDay = end.subtract(1, "minute");
  const day = (d: Dayjs) => formatDay(d).toLowerCase();
  switch (phase) {
    case "upcoming":
      return `starts ${day(start)}`;
    case "closing":
      return `your posting window has closed · summary ready ${readyIn}`;
    case "ended":
      return `ended ${day(lastDay)}`;
    case "running": {
      const { day: today, total } = socialLogDay({ start, end, now });
      return `day ${today} of ${total} · ends ${day(lastDay)}`;
    }
  }
};

/**
 * Which of a social log's days `now` is, in the viewer's own window: day 3 of 7. An end
 * on the stroke of midnight belongs to the day before; before the start it's day 1, after
 * the end the last day.
 */
export const socialLogDay = ({
  start,
  end,
  now,
}: {
  start: Dayjs;
  end: Dayjs;
  now: Dayjs;
}): { day: number; total: number } => {
  const first = start.startOf("day");
  const total = end.subtract(1, "minute").startOf("day").diff(first, "day") + 1;
  const day = Math.min(Math.max(now.startOf("day").diff(first, "day") + 1, 1), total);
  return { day, total };
};
