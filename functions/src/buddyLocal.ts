import { DocumentReference, Firestore, getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { callerUserRef } from "./checkIn";
import { dayIn } from "./knickknacks";
import {
  BuddyLocal,
  buildBuddyLocal,
  CachedHolidays,
  CachedWeather,
  cellKey,
  claimHeld,
  FETCH_CLAIM_MS,
  ForecastDay,
  Holiday,
  holidayYears,
  nagerUrl,
  openMeteoUrl,
  parseNager,
  parseOpenMeteo,
  parseUserPlace,
  PlaceCoords,
  shouldFetchHolidays,
  shouldFetchWeather,
} from "./buddyLocalPlan";
import { reportError, withSentryCall } from "./sentry";

const FETCH_TIMEOUT_MS = 5000;

const getJson = async (url: string): Promise<unknown> => {
  const response = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  // Nager.Date answers 204/404 for a country it doesn't cover: no holidays, not an error.
  if (response.status === 204 || response.status === 404) return [];
  if (!response.ok) throw new Error(`${new URL(url).host} answered ${response.status}`);
  return response.json();
};

/**
 * Read a cache doc and, if it wants fetching, claim the fetch in the same transaction, so
 * of several requests that find it stale at once only one goes out (the query budget).
 */
const readOrClaim = async <T extends { claimedAt?: number }>(
  db: Firestore,
  ref: DocumentReference,
  shouldFetch: (cached: T | undefined, now: number) => boolean,
  now: number,
): Promise<{ cached: T | undefined; claimed: boolean }> =>
  db.runTransaction(async (tx) => {
    const cached = (await tx.get(ref)).data() as T | undefined;
    if (!shouldFetch(cached, now)) return { cached, claimed: false };
    tx.set(ref, { claimedAt: now }, { merge: true });
    return { cached, claimed: true };
  });

const CLAIM_POLL_MS = 1000;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Someone else holds the claim and nothing is on file yet (a cell's first request): wait
 * for their answer rather than return empty, which the client would keep for hours.
 */
const awaitClaimed = async <T>(
  ref: DocumentReference,
  has: (cached: T | undefined) => boolean,
): Promise<T | undefined> => {
  let cached: T | undefined;
  for (let waited = 0; waited < FETCH_CLAIM_MS; waited += CLAIM_POLL_MS) {
    await sleep(CLAIM_POLL_MS);
    cached = (await ref.get()).data() as T | undefined;
    if (has(cached)) break;
  }
  return cached;
};

/**
 * The cell's forecast: from weather_cache/{cell} while fresh, else one Open-Meteo request
 * shared by everyone in that cell. A failed fetch serves what's on file (if anything) and
 * holds off retrying for a while.
 */
const cachedWeather = async (
  db: Firestore,
  coords: PlaceCoords,
  now: number,
): Promise<ForecastDay[]> => {
  const ref = db.collection("weather_cache").doc(cellKey(coords));
  const { cached, claimed } = await readOrClaim(db, ref, shouldFetchWeather, now);
  if (!claimed) {
    if (cached?.days?.length || !claimHeld(cached, now)) return cached?.days ?? [];
    const settled = await awaitClaimed<CachedWeather>(
      ref,
      (c) => !!c?.days?.length || (c?.failedAt ?? 0) >= now - FETCH_CLAIM_MS,
    );
    return settled?.days ?? [];
  }
  try {
    const days = parseOpenMeteo(await getJson(openMeteoUrl(coords)));
    if (!days.length) throw new Error("Open-Meteo answered without daily data");
    await ref.set({ fetchedAt: now, days } satisfies CachedWeather);
    return days;
  } catch (error) {
    reportError(error, { action: "buddy_weather", level: "warning" });
    await ref.set({ failedAt: now }, { merge: true }).catch(() => undefined);
    return cached?.days ?? [];
  }
};

/** A country's holidays for one year: holiday_cache/{CC}_{year}, fetched once a year. */
const cachedHolidays = async (
  db: Firestore,
  country: string,
  year: number,
  now: number,
): Promise<Holiday[]> => {
  const ref = db.collection("holiday_cache").doc(`${country}_${year}`);
  const { cached, claimed } = await readOrClaim(db, ref, shouldFetchHolidays, now);
  if (!claimed) {
    if (cached?.fetchedAt !== undefined || !claimHeld(cached, now)) return cached?.holidays ?? [];
    const settled = await awaitClaimed<CachedHolidays>(ref, (c) => c?.fetchedAt !== undefined);
    return settled?.holidays ?? [];
  }
  let holidays: Holiday[] = [];
  try {
    holidays = parseNager(await getJson(nagerUrl(country, year)));
  } catch (error) {
    reportError(error, { action: "buddy_holidays", level: "warning", extra: { country } });
  }
  // Empty (unsupported country or a failed fetch) is stored too, so it's retried daily.
  await ref.set({ fetchedAt: now, holidays } satisfies CachedHolidays);
  return holidays;
};

/**
 * Weather and public holidays for the caller's own city, as words, for the budget buddy's
 * day lines. Coordinates come only from the caller's user doc (rounded to 0.1° when saved),
 * never from the request, so this can't be used to look up anywhere else. Null when they
 * haven't picked a city or turned it off (users.buddyLocal === false).
 */
export const buddyLocalDay = onCall(
  withSentryCall("buddyLocalDay", async (request): Promise<BuddyLocal | null> => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Sign in first.");
    const db = getFirestore();
    const userRef = await callerUserRef(db, uid);
    if (!userRef) return null;
    const place = parseUserPlace((await userRef.get()).data());
    if (!place) return null;

    const now = Date.now();
    const today = dayIn(now, place.timezone);
    const [days, holidays] = await Promise.all([
      cachedWeather(db, place.coords, now),
      place.country
        ? Promise.all(
            holidayYears(today).map((year) => cachedHolidays(db, place.country!, year, now)),
          ).then((years) => years.flat())
        : Promise.resolve([]),
    ]);
    return buildBuddyLocal({ today, days, holidays });
  }),
);
