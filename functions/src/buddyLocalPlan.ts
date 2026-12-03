/**
 * Pure parts of buddyLocalDay (buddyLocal.ts): what the buddy can say about the weather
 * and public holidays where the person lives. Everything leaves the server as words
 * ("rain", "cold"), never numbers, like the rest of the buddy.
 *
 * Weather: Open-Meteo daily forecast, cached per 0.1° cell for WEATHER_TTL_MS.
 * Holidays: Nager.Date, cached per country and year; nationwide ones only, since we
 * don't know the region.
 */

export type Sky = "clear" | "cloudy" | "fog" | "rain" | "snow" | "storm";
export type Temp = "freezing" | "cold" | "mild" | "warm" | "hot";
export type DayWeather = { sky: Sky; temp: Temp; wet: boolean };

export type BuddyLocal = {
  weather?: { today?: DayWeather; tomorrow?: DayWeather };
  holiday?: { today?: string; tomorrow?: string };
};

export type PlaceCoords = { lat: number; lon: number };

/** One day of the forecast as cached: the raw values, classified on the way out. */
export type ForecastDay = {
  date: string;
  code: number;
  tMax: number;
  tMin: number;
  /** Highest chance of rain in the day, 0–100; null when not given. */
  rain: number | null;
};
export type CachedWeather = {
  fetchedAt: number;
  days: ForecastDay[];
  failedAt?: number;
  /** When a request took the job of fetching this cell (see FETCH_CLAIM_MS). */
  claimedAt?: number;
};

export type Holiday = { date: string; name: string };
/** fetchedAt is missing while only a claim is on file (the first fetch is under way). */
export type CachedHolidays = { fetchedAt?: number; holidays?: Holiday[]; claimedAt?: number };

/** A forecast is refetched after this long, at most. */
export const WEATHER_TTL_MS = 3 * 60 * 60 * 1000;
/** After a failed weather fetch, wait this long before trying that cell again. */
export const WEATHER_RETRY_MS = 30 * 60 * 1000;
/**
 * While a request is fetching a cell or country, others don't: they serve what's on file.
 * Longer than the fetch timeout, so a claim left by a crashed request lapses soon after.
 */
export const FETCH_CLAIM_MS = 15 * 1000;
/** A country with no holidays on file (unsupported, or the fetch failed) is retried daily. */
export const HOLIDAY_RETRY_MS = 24 * 60 * 60 * 1000;

/**
 * What saved coordinates belong to: "Kyoto, Japan|Asia/Tokyo". Saved with them (client and
 * backfill); null when there's no city to belong to. Keep in step with src/utils/placeCoords.ts.
 */
export const placeKeyOf = (timezonePlace: unknown, timezone: unknown): string | null =>
  typeof timezonePlace === "string" && timezonePlace && typeof timezone === "string" && timezone
    ? `${timezonePlace}|${timezone}`
    : null;

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/**
 * The user-doc fields the callable needs, or null when it has nothing to go on (no city,
 * or the person turned it off).
 */
export const parseUserPlace = (
  data: Record<string, unknown> | undefined,
): { coords: PlaceCoords; country: string | null; timezone: string | null } | null => {
  if (!data || data.buddyLocal === false) return null;
  // The coordinates only count while they belong to the city and zone on file: an older
  // client that changes the city (or picks a bare zone) leaves them behind unchanged.
  if (data.placeKey !== placeKeyOf(data.timezonePlace, data.timezone)) return null;
  const coords = data.placeCoords as Partial<PlaceCoords> | undefined;
  if (!coords || !finite(coords.lat) || !finite(coords.lon)) return null;
  if (Math.abs(coords.lat) > 90 || Math.abs(coords.lon) > 180) return null;
  const country =
    typeof data.placeCountry === "string" && /^[A-Z]{2}$/.test(data.placeCountry)
      ? data.placeCountry
      : null;
  const timezone = typeof data.timezone === "string" ? data.timezone : null;
  return { coords: { lat: coords.lat, lon: coords.lon }, country, timezone };
};

/** The cache doc id for a cell: rounded again here, whatever the client saved. */
export const cellKey = ({ lat, lon }: PlaceCoords): string =>
  `${(Math.round(lat * 10) / 10).toFixed(1)}_${(Math.round(lon * 10) / 10).toFixed(1)}`;

export const openMeteoUrl = ({ lat, lon }: PlaceCoords): string => {
  const params = new URLSearchParams({
    latitude: (Math.round(lat * 10) / 10).toFixed(1),
    longitude: (Math.round(lon * 10) / 10).toFixed(1),
    daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
    timezone: "auto",
    // Three days, so a forecast fetched before midnight still has the new tomorrow.
    forecast_days: "3",
  });
  return `https://api.open-meteo.com/v1/forecast?${params}`;
};

export const nagerUrl = (country: string, year: number): string =>
  `https://date.nager.at/api/v3/PublicHolidays/${year}/${country}`;

/** Open-Meteo's daily block → forecast days; days with missing values are dropped. */
export const parseOpenMeteo = (json: unknown): ForecastDay[] => {
  const daily = (json as { daily?: Record<string, unknown[]> } | null)?.daily;
  if (!daily || !Array.isArray(daily.time)) return [];
  const days: ForecastDay[] = [];
  daily.time.forEach((date, i) => {
    const code = daily.weather_code?.[i];
    const tMax = daily.temperature_2m_max?.[i];
    const tMin = daily.temperature_2m_min?.[i];
    const rain = daily.precipitation_probability_max?.[i];
    if (typeof date !== "string" || !finite(code) || !finite(tMax) || !finite(tMin)) return;
    days.push({ date, code, tMax, tMin, rain: finite(rain) ? rain : null });
  });
  return days;
};

/** Nager.Date's list → nationwide holidays only. */
export const parseNager = (json: unknown): Holiday[] => {
  if (!Array.isArray(json)) return [];
  return json.flatMap((h: { date?: unknown; name?: unknown; global?: unknown }) =>
    typeof h?.date === "string" && typeof h.name === "string" && h.global === true
      ? [{ date: h.date, name: h.name.slice(0, 60) }]
      : [],
  );
};

/** WMO weather interpretation codes (what Open-Meteo returns) → sky. */
export const skyOf = (code: number): Sky => {
  if (code <= 1) return "clear";
  if (code <= 3) return "cloudy";
  if (code === 45 || code === 48) return "fog";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code >= 95) return "storm";
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return "rain";
  return "cloudy";
};

/** By the day's high, in °C: how the day feels going out. */
export const tempOf = (tMax: number): Temp => {
  if (tMax <= 0) return "freezing";
  if (tMax < 10) return "cold";
  if (tMax < 22) return "mild";
  if (tMax < 29) return "warm";
  return "hot";
};

export const dayWeather = (day: ForecastDay): DayWeather => {
  const sky = skyOf(day.code);
  return {
    sky,
    temp: tempOf(day.tMax),
    wet: sky === "rain" || sky === "snow" || sky === "storm" || (day.rain ?? 0) >= 60,
  };
};

/** Fresh: fetched lately, and covering every date asked about (today and tomorrow). */
export const weatherFresh = (
  cached: CachedWeather | undefined,
  now: number,
  needed: readonly string[] = [],
): boolean =>
  !!cached?.days?.length &&
  now - (cached.fetchedAt ?? 0) < WEATHER_TTL_MS &&
  needed.every((date) => cached.days!.some((d) => d.date === date));

/** Another request is fetching this right now. */
export const claimHeld = (cached: { claimedAt?: number } | undefined, now: number): boolean =>
  !!cached?.claimedAt && now - cached.claimedAt < FETCH_CLAIM_MS;

/** Whether to try fetching a cell now: stale, not just failed, and nobody else fetching. */
export const shouldFetchWeather = (
  cached: CachedWeather | undefined,
  now: number,
  needed: readonly string[] = [],
): boolean =>
  !weatherFresh(cached, now, needed) &&
  !(cached?.failedAt && now - cached.failedAt < WEATHER_RETRY_MS) &&
  !claimHeld(cached, now);

/** A year's holidays on file are good for the year; an empty list is retried daily. */
export const shouldFetchHolidays = (cached: CachedHolidays | undefined, now: number): boolean =>
  (cached?.fetchedAt === undefined ||
    (!cached.holidays?.length && now - cached.fetchedAt >= HOLIDAY_RETRY_MS)) &&
  !claimHeld(cached, now);

/** "YYYY-MM-DD" one day after `date`. */
export const nextDay = (date: string): string => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

/** The years whose holidays today and tomorrow need (two on New Year's Eve). */
export const holidayYears = (today: string): number[] =>
  Array.from(new Set([today, nextDay(today)].map((d) => Number(d.slice(0, 4)))));

export const buildBuddyLocal = ({
  today,
  days,
  holidays,
}: {
  today: string;
  days: ForecastDay[];
  holidays: Holiday[];
}): BuddyLocal => {
  const tomorrow = nextDay(today);
  const on = (date: string) => days.find((d) => d.date === date);
  const out: BuddyLocal = {};
  const todayW = on(today);
  const tomorrowW = on(tomorrow);
  if (todayW || tomorrowW) {
    out.weather = {
      ...(todayW ? { today: dayWeather(todayW) } : {}),
      ...(tomorrowW ? { tomorrow: dayWeather(tomorrowW) } : {}),
    };
  }
  const todayH = holidays.find((h) => h.date === today)?.name;
  const tomorrowH = holidays.find((h) => h.date === tomorrow)?.name;
  if (todayH || tomorrowH) {
    out.holiday = {
      ...(todayH ? { today: todayH } : {}),
      ...(tomorrowH ? { tomorrow: tomorrowH } : {}),
    };
  }
  return out;
};

/**
 * Fresh weather fetches one account may set off in a day, by distinct cell. Moving city a
 * couple of times is fine; writing made-up coordinates over and over only gets what's
 * already cached.
 */
export const MAX_FETCH_CELLS_PER_USER_DAY = 3;
/** All weather fetches in a (UTC) day: half Open-Meteo's free 10,000, whatever happens. */
export const MAX_WEATHER_FETCHES_PER_DAY = 5000;

/** users/{id}/buddy/localCells: the cells this account set off fetches for today. */
export type UserCells = { day: string; cells: string[] };
/** weather_budget/{day}: weather fetches made that (UTC) day. */
export type WeatherBudget = { count: number };

export const utcDay = (now: number): string => new Date(now).toISOString().slice(0, 10);

/** Whether this account may set off a fetch for `cell` today, and the record to keep. */
export const userCellAllowed = (
  doc: Partial<UserCells> | undefined,
  day: string,
  cell: string,
  max = MAX_FETCH_CELLS_PER_USER_DAY,
): { allowed: boolean; next: UserCells | null } => {
  const cells = doc?.day === day && Array.isArray(doc.cells) ? doc.cells : [];
  if (cells.includes(cell)) return { allowed: true, next: null };
  if (cells.length >= max) return { allowed: false, next: null };
  return { allowed: true, next: { day, cells: [...cells, cell] } };
};

/** Whether the day's budget has room for one more fetch, and its count after taking it. */
export const takeWeatherBudget = (
  doc: Partial<WeatherBudget> | undefined,
  max = MAX_WEATHER_FETCHES_PER_DAY,
): { allowed: boolean; count: number } => {
  const count = typeof doc?.count === "number" ? doc.count : 0;
  return count >= max ? { allowed: false, count } : { allowed: true, count: count + 1 };
};
