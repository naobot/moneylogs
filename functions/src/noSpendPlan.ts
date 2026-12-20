import { isOneOff } from "./ledgerAggregate";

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

type DayEntry = {
  categoryId?: unknown;
  scheduleId?: unknown;
  oneOff?: unknown;
  kind?: unknown;
};

/**
 * A fixed cost (rent, bills: in one of the log's fixed categories, `fixedIds`, from
 * fixedCategoryIds) or a scheduled payment's entry: paid in lumps, by arrangement, and no
 * sign of a spending day, as the buddy calls a rent-only day usual. No-spend days ignore
 * them. A one-off counts, even in a fixed category, as it does everywhere else.
 */
export const isFixedSpend = (e: DayEntry, fixedIds: ReadonlySet<string>): boolean =>
  typeof e.scheduleId === "string" ||
  (typeof e.categoryId === "string" && fixedIds.has(e.categoryId) && !isOneOff(e));

/**
 * Whether an entry write puts the author's spending on its day for the first time, so a
 * no-spend confirmation there no longer holds: logged, moved onto the day, moved out of a
 * fixed category (isFixedSpend), or (split costs) a cost someone else paid corrected to
 * the author's own (PR #420 review). A cost a person without an account paid isn't money
 * out of the author's hands.
 */
export const startsCountingOnDay = (
  before: unknown,
  after: unknown,
  fixedIds: ReadonlySet<string>,
): boolean => {
  const counts = (e: unknown) =>
    !!e &&
    typeof (e as { paidBy?: unknown }).paidBy !== "string" &&
    !isFixedSpend(e as DayEntry, fixedIds);
  if (!counts(after)) return false;
  const day = (after as { date?: unknown }).date;
  return !counts(before) || (before as { date?: unknown }).date !== day;
};

/**
 * Whether an entry means `uid` logged spending on its day, so the day can't be confirmed
 * as no-spend: theirs, and money out of their hands. A cost a person without an account
 * paid isn't, nor is a payment someone made them (split costs), nor a fixed cost or a
 * scheduled payment (isFixedSpend, by the log's `fixedIds`). The one test for the
 * confirmation callable and the app's offers (PR #420 review).
 */
export const blocksNoSpend = (
  e: DayEntry & { authorUid?: unknown; paidBy?: unknown; from?: unknown },
  uid: string,
  fixedIds: ReadonlySet<string>,
): boolean =>
  e.authorUid === uid &&
  typeof e.paidBy !== "string" &&
  !(e.kind === "payment" && e.from !== uid) &&
  !isFixedSpend(e, fixedIds);
