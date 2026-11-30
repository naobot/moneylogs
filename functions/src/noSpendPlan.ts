/**
 * Which day a confirmNoSpendDay call is for (noSpend.ts). Without `requested`, today; with
 * it, today or an earlier day of today's month (the entry list offers those, S14). A later
 * day, an earlier month or anything that isn't a "YYYY-MM-DD" date is refused: the reason,
 * for an "invalid-argument" error.
 */
export const noSpendDayToConfirm = (
  today: string,
  requested: unknown,
): { day: string; isToday: boolean } | { refused: string } => {
  if (requested === undefined || requested === null) return { day: today, isToday: true };
  if (typeof requested !== "string" || !isDay(requested)) return { refused: "Not a day." };
  if (requested > today) return { refused: "That day hasn't happened yet." };
  if (requested.slice(0, 7) !== today.slice(0, 7)) {
    return { refused: "Only days of this month can be no-spend days." };
  }
  return { day: requested, isToday: requested === today };
};

/** A real calendar day as "YYYY-MM-DD". */
const isDay = (s: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.valueOf()) && d.toISOString().slice(0, 10) === s;
};
