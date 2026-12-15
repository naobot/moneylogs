import { useMemo } from "react";
import dayjs from "@/utils/configuredDayjs";
import { useMaybeCurrentUser } from "@/contexts/currentUserContextObject";
import { isPreviewBuild } from "@/features/ledger/split/intro/splitIntroRules";
import { deviceTimezone, isSnowSeason, snowHemisphere } from "./snowSeason";

/**
 * Whether there's snow to show here and now: a northern winter (isSnowSeason), or any day
 * on a PR preview build, so it can be looked at. Snowfall falls only then, and the Display
 * switch for it shows only then. The date is read once a visit: a tab open across 21 Dec
 * starts snowing on its next load.
 */
export const useSnowSeason = (): boolean => {
  const user = useMaybeCurrentUser()?.user;
  const hemisphere = snowHemisphere(user, deviceTimezone());
  return useMemo(() => isPreviewBuild() || isSnowSeason(dayjs(), hemisphere), [hemisphere]);
};
