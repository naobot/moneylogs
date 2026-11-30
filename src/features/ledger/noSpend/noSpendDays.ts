import { httpsCallable } from "firebase/functions";
import { functions } from "@/config/firebase-config";
import { storage } from "@/platform";
import dayjs from "@/utils/configuredDayjs";

const confirmTodayCallable = httpsCallable<void, { ok: true }>(functions, "confirmNoSpendDay");
// Earlier days have their own function: an older server would ignore a `day` sent to
// confirmNoSpendDay and confirm today instead, where a missing function just fails.
const confirmPastCallable = httpsCallable<{ day: string }, { ok: true }>(
  functions,
  "confirmPastNoSpendDay",
);

/**
 * Tell the server a day was a no-spend day: today (in the person's timezone, decided
 * there) without `day`, or an earlier day of the current month. Rejected with
 * "failed-precondition" if they've logged anything dated that day in any log.
 */
export const confirmNoSpendDay = (day?: string) =>
  day ? confirmPastCallable({ day }) : confirmTodayCallable();

/** An earlier day as its check names it: "thu 26". */
export const noSpendDayLabel = (day: string): string => dayjs(day).format("ddd D").toLowerCase();

/** Whether a callable error means "you've logged something today already". */
export const isAlreadyLogged = (error: unknown): boolean =>
  (error as { code?: string } | null)?.code === "functions/failed-precondition";

/** The log the server found today's entry in, when it said (older servers don't). */
export const alreadyLoggedIn = (error: unknown): string | null => {
  const title = (error as { details?: { ledgerTitle?: unknown } } | null)?.details?.ledgerTitle;
  return typeof title === "string" && title ? title : null;
};

/** The toast when the server refuses the day: today, or an earlier day `on` ("thu 26"). */
export const alreadyLoggedMessage = (
  ledgerTitle: string | null,
  on: string | null = null,
): string => {
  const when = on ? `on ${on}` : "today";
  return ledgerTitle
    ? `You logged something in ${ledgerTitle} ${when}, so it can't be a no-spend day.`
    : `You've logged something ${when} already.`;
};

// The buddy cheers a confirmed day once, whichever log it's opened in. One key holding the
// last day cheered; losing it (private mode) only means it might cheer twice.
const CHEER_KEY = "ML__buddy_nospend";

export const cheeredNoSpend = (day: string): boolean => storage.get(CHEER_KEY) === day;

export const markCheeredNoSpend = (day: string) => {
  storage.set(CHEER_KEY, day);
};
