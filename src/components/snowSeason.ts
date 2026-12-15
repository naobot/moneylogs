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

/**
 * Old-school flakes: mostly small ones (dots, stars), the odd bigger one. ASCII and
 * Latin-1 only, all in Hack, so no phone turns one into an emoji (no ❄).
 */
const CHARS = [".", ".", "·", "*", "*", "+", "'", "`", ",", ":", "°", "o", "x", "×"];
const FLAKE_COUNT = 36;

/** A fixed shuffle (not Math.random), so the flakes are the same on every render. */
const unit = (n: number) => {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
};

export type Flake = {
  char: string;
  /** Across the screen, 0–100 (vw). */
  left: number;
  /** Seconds to fall the whole screen. */
  duration: number;
  /** Seconds into its fall when the page opens, so the screen starts full. */
  offset: number;
  /** How far it sways sideways, in em. */
  drift: number;
  opacity: number;
};

export const FLAKES: readonly Flake[] = Array.from({ length: FLAKE_COUNT }, (_, i) => {
  const duration = 14 + unit(i + 1) * 14;
  return {
    char: CHARS[Math.floor(unit(i + 101) * CHARS.length)],
    left: Math.round(unit(i + 201) * 1000) / 10,
    duration: Math.round(duration * 10) / 10,
    offset: Math.round(unit(i + 301) * duration * 10) / 10,
    drift: Math.round((unit(i + 401) * 4 - 2) * 10) / 10,
    opacity: Math.round((0.5 + unit(i + 501) * 0.5) * 100) / 100,
  };
});
