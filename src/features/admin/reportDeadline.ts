/** How long a report may wait before someone acts on it (App Store guideline 1.2). */
export const REPORT_DEADLINE_HOURS = 24;

const HOUR = 3_600_000;

export type ReportDeadline = {
  /** Whole hours since it was reported. */
  ageHours: number;
  /** Whole hours left to act, 0 once overdue. */
  leftHours: number;
  /** Whole hours past the deadline, 0 until then. */
  overHours: number;
  overdue: boolean;
};

/** Where a report stands against the 24-hour deadline, or null with no report time. */
export const reportDeadline = (createdAt: string | null, now: number): ReportDeadline | null => {
  if (!createdAt) return null;
  const age = Math.max(0, now - Date.parse(createdAt));
  if (Number.isNaN(age)) return null;
  const limit = REPORT_DEADLINE_HOURS * HOUR;
  const overdue = age >= limit;
  return {
    ageHours: Math.floor(age / HOUR),
    leftHours: overdue ? 0 : Math.ceil((limit - age) / HOUR),
    overHours: overdue ? Math.floor((age - limit) / HOUR) : 0,
    overdue,
  };
};

/** A span of hours, short: "<1h", "5h", "3d". */
export const hoursShort = (hours: number): string =>
  hours < 1 ? "<1h" : hours < 48 ? `${hours}h` : `${Math.floor(hours / 24)}d`;

/** The reports nav hint with an empty queue. */
export const NONE_OPEN = "none open";

/** The reports nav hint, from each reported thing's first report time: "none open", "3 open · oldest 5h", "3 open · 1 overdue". */
export const reportsSummary = (oldestPerItem: (string | null)[], now: number): string => {
  if (oldestPerItem.length === 0) return NONE_OPEN;
  const deadlines = oldestPerItem.map((at) => reportDeadline(at, now));
  const overdue = deadlines.filter((d) => d?.overdue).length;
  const open = `${oldestPerItem.length} open`;
  if (overdue) return `${open} · ${overdue} overdue`;
  const oldest = deadlines.reduce((max, d) => Math.max(max, d?.ageHours ?? 0), 0);
  return `${open} · oldest ${hoursShort(oldest)}`;
};
