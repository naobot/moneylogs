import dayjs from "@/utils/configuredDayjs";
import { useCurrentUser } from "@/contexts";
import { useLedgerMonths } from "@/hooks/useLedgerMonths";
import { useNoSpendDays } from "@/hooks/useNoSpendDays";
import { useLoggedDaysElsewhere } from "@/hooks/useLoggedDaysElsewhere";
import { useNow } from "@/hooks/useNow";
import { Ledger } from "@/types/ledger";
import { shiftMonth, todayInTz } from "@/utils/ledger";
import { buddyMood } from "./buddyMood";
import { useBuddyLocal } from "./useBuddyLocal";
import { boundPlace } from "@/utils/placeCoords";

const localHourIn = (now: dayjs.Dayjs, timezone?: string | null): number => {
  try {
    return (timezone ? now.tz(timezone) : now).hour();
  } catch {
    return now.hour();
  }
};

/**
 * The buddy's state for a log right now, in the viewer's timezone: the same mood, seed and
 * sleep the log's buddy shows, for anything that needs to match it (the buddy itself, share
 * cards). `isSuccess` is false until the month docs and no-spend days are in, so the face
 * doesn't flash from idle.
 */
export const useBuddyMood = (
  ledger: Pick<Ledger, "id" | "categories" | "monthlyBudget" | "memberUids">,
) => {
  const { user } = useCurrentUser();
  const now = useNow();
  const today = todayInTz(user?.timezone, now.valueOf());
  const month = today.slice(0, 7);
  const localHour = localHourIn(now, user?.timezone);

  const previousMonth = shiftMonth(month, -1);
  const { byMonth, isSuccess: monthsLoaded } = useLedgerMonths({
    ledgerId: ledger.id,
    from: previousMonth,
    to: month,
  });

  // Only confirmed days count as no-spend: an unlogged day may just have been forgotten.
  const noSpend = useNoSpendDays();
  const shared = (ledger.memberUids?.length ?? 0) > 1;
  // A no-spend day is the person's, not the log's: spending in another of their logs today
  // (a sublog's main log, say) means this log being empty isn't one. Shared logs don't
  // judge the day at all, so they don't look.
  const elsewhere = useLoggedDaysElsewhere({
    ledgerId: ledger.id,
    from: today,
    to: today,
    enabled: !shared,
  });
  // `has`, not the title: a log's title says where, not whether.
  const spentElsewhere = elsewhere.days.has(today);
  const elsewhereTitle = elsewhere.days.get(today)?.trim() || null;
  // All have to be in: without the no-spend days, an already confirmed day looks
  // unconfirmed; without the other logs, a day spent elsewhere looks empty.
  const isSuccess = monthsLoaded && noSpend.isSuccess && !elsewhere.isLoading;

  // Where they live: the season from their city, the weather and holidays from the server.
  // Neither holds the buddy up.
  const coords = user?.buddyLocal !== false ? boundPlace(user)?.coords : undefined;
  const hemisphere = coords ? (coords.lat < 0 ? "south" : "north") : null;
  const local = useBuddyLocal(today, now.valueOf());

  // Cheap enough to work out on every render: two month docs and a few categories.
  const state = buddyMood({
    ledgerId: ledger.id,
    categories: ledger.categories ?? [],
    monthlyBudget: ledger.monthlyBudget,
    current: byMonth[month],
    previous: byMonth[previousMonth],
    today,
    localHour,
    confirmedNoSpend: noSpend.days,
    hemisphere,
    local,
    // Others' spending never moves the buddy (BuddyFacts.shared).
    shared,
    spentElsewhere,
    elsewhereTitle,
  });

  return {
    state,
    today,
    month,
    previousMonth,
    localHour,
    byMonth,
    noSpend,
    spentElsewhere,
    isSuccess,
  };
};
