import { useState } from "react";

import { useCurrentUser } from "@/contexts";
import { CHECK_IN_FROM_HOUR } from "@/features/ledger/buddy/buddyCheckIn";
import { useNow } from "@/hooks/useNow";
import { useNoSpendDays } from "@/hooks/useNoSpendDays";
import { useLoggedDaysElsewhere } from "@/hooks/useLoggedDaysElsewhere";
import { useToastContext } from "@/hooks/useToastContext";
import dayjs from "@/utils/configuredDayjs";
import { reportError } from "@/utils/reportError";
import { whileHoldingNavigation } from "@/utils/navigationHold";
import { hourInTz } from "@/utils/ledger";

import {
  alreadyLoggedIn,
  alreadyLoggedMessage,
  confirmNoSpendDay,
  isAlreadyLogged,
  noSpendDayLabel,
} from "./noSpendDays";

import { track } from "@/utils/analytics";

/**
 * "nothing spent today": the person telling the buddy a day was a no-spend day. A day with
 * nothing logged could just be a forgotten one, so only a confirmed day counts (the buddy's
 * streak; today's also gets the buddy's cheer and a quiet lift to luck on the server).
 * Offered for today and for the earlier days of the current month, never earlier months.
 * The day is the person's, not this log's: it's not offered for a day they've logged
 * something on here or in any of their other logs, and the server checks again on
 * confirming. Today waits until 17:00 in their timezone: a day isn't no-spend until most of
 * it is over. That's when the buddy starts asking about it too.
 */
export const NO_SPEND_FROM_HOUR = CHECK_IN_FROM_HOUR;

export type NoSpendOffer = {
  /** YYYY-MM-DD */
  day: string;
  isToday: boolean;
  /** hidden: nothing to show (yet, or at all); ask: the check; confirmed: the settled line. */
  status: "hidden" | "ask" | "confirmed";
  /** The day has my entries, none of which count (rent, a cost someone else paid). */
  besidesEntries: boolean;
  saving: boolean;
  confirm: () => Promise<void>;
};

/** "YYYY-MM-DD" days from `from` to `to`, inclusive, latest first. */
export const daysFromTo = (from: string, to: string): string[] => {
  const days: string[] = [];
  for (let d = dayjs(to); d.format("YYYY-MM-DD") >= from; d = d.subtract(1, "day")) {
    days.push(d.format("YYYY-MM-DD"));
  }
  return days;
};

/**
 * The no-spend checks for this month, today first: one per day from the later of the
 * month's first day and `firstDay` (when the log was made) up to today. The log calls this
 * so those days get a place in the entry list even with nothing logged.
 */
export const useNoSpendMonth = ({
  ledgerId,
  today,
  firstDay,
  loggedDays,
  otherEntryDays,
  enabled = true,
}: {
  ledgerId: string;
  today: string;
  /** The first day the log existed (YYYY-MM-DD); no checks before it. */
  firstDay?: string;
  /** Days the person has an entry on in this log that ends a no-spend day (blocksNoSpend). */
  loggedDays: ReadonlySet<string>;
  /** Days the person has any entry on in this log. */
  otherEntryDays?: ReadonlySet<string>;
  /** False when the log isn't showing today's month (or is still loading). */
  enabled?: boolean;
}): NoSpendOffer[] => {
  const { user } = useCurrentUser();
  // Re-renders each minute, so an open log offers today's check once 17:00 comes round.
  const now = useNow();
  const evening = hourInTz(user?.timezone, now.valueOf()) >= NO_SPEND_FROM_HOUR;
  const monthStart = `${today.slice(0, 7)}-01`;
  const from = firstDay && firstDay > monthStart ? firstDay : monthStart;
  const days = from <= today ? daysFromTo(from, today) : [];
  const { days: confirmed, isSuccess } = useNoSpendDays();
  // Today alone, before the evening or once logged, has nothing to look up elsewhere.
  const needsElsewhere = days.length > 1 || (evening && !loggedDays.has(today));
  const other = useLoggedDaysElsewhere({
    ledgerId,
    from,
    to: today,
    enabled: enabled && needsElsewhere,
  });
  const { showToast } = useToastContext();
  const [saving, setSaving] = useState<string | null>(null);

  const confirm = async (day: string) => {
    const isToday = day === today;
    setSaving(day);
    try {
      // The confirmed day arrives through the live query, which swaps the check out.
      // Stay on this log until the server answers, so the confirmation, the buddy's cheer
      // or an error doesn't turn up in another log. Today is left to the server's clock.
      await whileHoldingNavigation(() => confirmNoSpendDay(isToday ? undefined : day));
      track("no_spend_day", { past_day: !isToday });
    } catch (error) {
      if (isAlreadyLogged(error)) {
        const on = isToday ? null : noSpendDayLabel(day);
        showToast(alreadyLoggedMessage(alreadyLoggedIn(error), on), "error");
      } else {
        reportError(error, { feature: "no_spend_day", action: "confirm" });
        showToast("Couldn't save that. Please try again.", "error");
      }
    } finally {
      setSaving(null);
    }
  };

  return days.map((day) => {
    const isToday = day === today;
    // Nothing until the confirmed days load, so a confirmed day doesn't flash as the
    // check; nor while the other logs are being checked.
    const status: NoSpendOffer["status"] =
      !enabled || !isSuccess
        ? "hidden"
        : confirmed.has(day)
          ? "confirmed"
          : (isToday && !evening) || loggedDays.has(day) || other.isLoading || other.days.has(day)
            ? "hidden"
            : "ask";
    return {
      day,
      isToday,
      status,
      besidesEntries: !!otherEntryDays?.has(day) && !loggedDays.has(day),
      saving: saving === day,
      confirm: () => confirm(day),
    };
  });
};
