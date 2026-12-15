import dayjs from "@/utils/configuredDayjs";
import { boundPlace, PlaceCoords } from "@/utils/placeCoords";
import { Hemisphere, hemisphereOf } from "@/features/ledger/buddy/knickknacks/seasons";

/**
 * Snow falls from 21 December to 21 February, both days included, on the device's date,
 * and only in the northern hemisphere: it's summer down south.
 */
export const isSnowSeason = (date: dayjs.Dayjs, hemisphere: Hemisphere): boolean => {
  if (hemisphere !== "north") return false;
  const month = date.month() + 1;
  const day = date.date();
  return (month === 12 && day >= 21) || month === 1 || (month === 2 && day <= 21);
};

type SnowUser = {
  timezone?: string;
  timezonePlace?: string;
  placeCoords?: PlaceCoords;
  placeCountry?: string;
  placeKey?: string;
};

/**
 * Where it's winter: the saved city's latitude when there is one, else the account's
 * timezone, else (signed out) the device's. Timezones the list doesn't know count as north.
 */
export const snowHemisphere = (
  user: SnowUser | null | undefined,
  deviceZone: string | undefined,
): Hemisphere => {
  const coords = boundPlace(user)?.coords;
  if (coords) return coords.lat < 0 ? "south" : "north";
  return hemisphereOf(user?.timezone || deviceZone);
};

/** The device's IANA timezone, if the browser says. */
export const deviceTimezone = (): string | undefined => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
};
