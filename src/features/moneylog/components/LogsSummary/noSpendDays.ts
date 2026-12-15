/**
 * No-spend days for a social log's summary. Every currency counts together: a day with
 * no spending is one with none in any currency, so the card doesn't change with the
 * currency toggle (a per-currency count would call every day of a trip's other
 * countries a no-spend day).
 *
 * Each author's days are counted on their own, so a group's figure is the average
 * member's, not a pooled day that only counts when nobody spent.
 */

export type DayPost = {
  authorId: string;
  /** The post's day, "YYYY-MM-DD", as the rest of the summary buckets it. */
  dayKey: string;
  /** postAmounts() of the post. */
  amounts: Record<string, number>;
};

export type NoSpendDays = {
  /** Days with posts that hold amounts, none above zero (a refund-only day included). */
  noSpend: number;
  /** Days with a post spending something, in any currency. */
  spent: number;
  /** The log's other days: nothing posted, or only posts without any amount. */
  noPost: number;
  /** How many authors the figures are averaged over (1 for one person's posts). */
  members: number;
};

/**
 * Per author, each day is "spent" if any of its posts spent something, else "no spend"
 * if any holds an amount (zero or a refund). The editor always saves an amount, 0 when
 * none is typed, so a post without one is from elsewhere and says nothing about money.
 * The counts are then averaged over the authors who posted at all. Days outside the
 * log's `totalDays` can't push "no post" below zero.
 */
export const countNoSpendDays = (posts: ReadonlyArray<DayPost>, totalDays: number): NoSpendDays => {
  const byAuthor = new Map<string, Map<string, "spent" | "noSpend">>();
  for (const { authorId, dayKey, amounts } of posts) {
    const values = Object.values(amounts);
    if (values.length === 0) continue;
    const days = byAuthor.get(authorId) ?? new Map<string, "spent" | "noSpend">();
    byAuthor.set(authorId, days);
    if (values.some((v) => v > 0)) days.set(dayKey, "spent");
    else if (!days.has(dayKey)) days.set(dayKey, "noSpend");
  }

  const members = byAuthor.size;
  if (members === 0) return { noSpend: 0, spent: 0, noPost: totalDays, members: 0 };

  let noSpend = 0;
  let spent = 0;
  let noPost = 0;
  for (const days of byAuthor.values()) {
    const s = [...days.values()].filter((d) => d === "spent").length;
    const n = days.size - s;
    spent += s;
    noSpend += n;
    noPost += Math.max(0, totalDays - days.size);
  }
  return { noSpend: noSpend / members, spent: spent / members, noPost: noPost / members, members };
};

/** A day count for the card: whole numbers as they are, averages to one decimal. */
export const formatDayCount = (n: number): string =>
  Number.isInteger(n) ? String(n) : n.toFixed(1);
