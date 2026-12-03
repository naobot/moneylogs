import { describe, it, expect } from "vite-plus/test";
import {
  buildBuddyLocal,
  cellKey,
  dayWeather,
  holidayYears,
  HOLIDAY_RETRY_MS,
  nextDay,
  openMeteoUrl,
  parseNager,
  placeKeyOf,
  parseOpenMeteo,
  parseUserPlace,
  FETCH_CLAIM_MS,
  shouldFetchHolidays,
  shouldFetchWeather,
  skyOf,
  takeWeatherBudget,
  tempOf,
  userCellAllowed,
  utcDay,
  WEATHER_RETRY_MS,
  WEATHER_TTL_MS,
  weatherFresh,
} from "./buddyLocalPlan";

const NOW = Date.UTC(2026, 11, 3, 12);

describe("parseUserPlace", () => {
  const user = {
    placeCoords: { lat: 35, lon: 135.8 },
    placeCountry: "JP",
    timezone: "Asia/Tokyo",
    timezonePlace: "Kyoto, Japan",
    placeKey: "Kyoto, Japan|Asia/Tokyo",
  };

  it("reads the caller's place", () => {
    expect(parseUserPlace(user)).toEqual({
      coords: { lat: 35, lon: 135.8 },
      country: "JP",
      timezone: "Asia/Tokyo",
    });
  });

  it("has nothing to go on without a city, or when turned off", () => {
    expect(parseUserPlace({})).toBeNull();
    expect(parseUserPlace(undefined)).toBeNull();
    expect(parseUserPlace({ ...user, buddyLocal: false })).toBeNull();
    expect(parseUserPlace({ ...user, placeCoords: { lat: 95, lon: 0 } })).toBeNull();
    expect(parseUserPlace({ ...user, placeCoords: { lat: "35", lon: 1 } })).toBeNull();
  });

  it("ignores coordinates left behind by an older client", () => {
    // Switched to a bare zone: the city label went, the coordinates stayed.
    expect(parseUserPlace({ ...user, timezonePlace: undefined, timezone: "UTC" })).toBeNull();
    // Switched to another city (Osaka), with the same zone but Kyoto's coordinates.
    expect(parseUserPlace({ ...user, timezonePlace: "Osaka, Japan" })).toBeNull();
    // Coordinates from before the key was saved.
    expect(parseUserPlace({ ...user, placeKey: undefined })).toBeNull();
    expect(placeKeyOf("Kyoto, Japan", "Asia/Tokyo")).toBe("Kyoto, Japan|Asia/Tokyo");
    expect(placeKeyOf("", "Asia/Tokyo")).toBeNull();
  });

  it("goes without holidays when the country isn't a code", () => {
    expect(parseUserPlace({ ...user, placeCountry: "Japan" })?.country).toBeNull();
  });
});

describe("cells", () => {
  it("round to a tenth of a degree, whatever was saved", () => {
    expect(cellKey({ lat: 35.04, lon: 135.76 })).toBe("35.0_135.8");
    expect(cellKey({ lat: -33.87, lon: 151.2 })).toBe("-33.9_151.2");
    expect(openMeteoUrl({ lat: 35.04, lon: 135.76 })).toContain("latitude=35.0&longitude=135.8");
    expect(openMeteoUrl({ lat: 35, lon: 135.8 })).toContain("forecast_days=3");
  });
});

describe("parsing", () => {
  it("reads Open-Meteo's daily block, dropping incomplete days", () => {
    expect(
      parseOpenMeteo({
        daily: {
          time: ["2026-12-03", "2026-12-04"],
          weather_code: [61, null],
          temperature_2m_max: [8.2, 9],
          temperature_2m_min: [2.1, 3],
          precipitation_probability_max: [90, 10],
        },
      }),
    ).toEqual([{ date: "2026-12-03", code: 61, tMax: 8.2, tMin: 2.1, rain: 90 }]);
    expect(parseOpenMeteo({ error: true })).toEqual([]);
    expect(parseOpenMeteo(null)).toEqual([]);
  });

  it("keeps nationwide holidays only", () => {
    expect(
      parseNager([
        { date: "2026-12-25", name: "Christmas Day", global: true },
        { date: "2026-08-03", name: "Civic Holiday", global: false, counties: ["CA-ON"] },
        { date: 5, name: "junk", global: true },
      ]),
    ).toEqual([{ date: "2026-12-25", name: "Christmas Day" }]);
    expect(parseNager({})).toEqual([]);
  });
});

describe("weather words", () => {
  it("sorts WMO codes into skies", () => {
    expect([0, 1, 2, 3, 45, 51, 63, 66, 71, 77, 80, 85, 95, 99].map(skyOf)).toEqual([
      "clear",
      "clear",
      "cloudy",
      "cloudy",
      "fog",
      "rain",
      "rain",
      "rain",
      "snow",
      "snow",
      "rain",
      "snow",
      "storm",
      "storm",
    ]);
  });

  it("goes by the day's high for temperature", () => {
    expect([-3, 0, 5, 15, 25, 33].map(tempOf)).toEqual([
      "freezing",
      "freezing",
      "cold",
      "mild",
      "warm",
      "hot",
    ]);
  });

  it("calls a cloudy day wet when rain is likely", () => {
    const day = { date: "2026-12-03", code: 3, tMax: 12, tMin: 5, rain: 70 };
    expect(dayWeather(day)).toEqual({ sky: "cloudy", temp: "mild", wet: true });
    expect(dayWeather({ ...day, rain: 20 }).wet).toBe(false);
    expect(dayWeather({ ...day, rain: null, code: 61 }).wet).toBe(true);
  });
});

describe("caching", () => {
  const days = [{ date: "2026-12-03", code: 0, tMax: 10, tMin: 2, rain: 0 }];

  it("refetches weather only once it's stale, and not right after a failure", () => {
    expect(shouldFetchWeather(undefined, NOW)).toBe(true);
    expect(shouldFetchWeather({ fetchedAt: NOW - WEATHER_TTL_MS + 1, days }, NOW)).toBe(false);
    expect(shouldFetchWeather({ fetchedAt: NOW - WEATHER_TTL_MS, days }, NOW)).toBe(true);
    const failed = { fetchedAt: 0, days, failedAt: NOW - WEATHER_RETRY_MS + 1 };
    expect(shouldFetchWeather(failed, NOW)).toBe(false);
    expect(shouldFetchWeather({ ...failed, failedAt: NOW - WEATHER_RETRY_MS }, NOW)).toBe(true);
  });

  it("keeps a year's holidays, and retries an empty year daily", () => {
    const christmas = [{ date: "2026-12-25", name: "Christmas Day" }];
    expect(shouldFetchHolidays(undefined, NOW)).toBe(true);
    expect(shouldFetchHolidays({ fetchedAt: 0, holidays: christmas }, NOW)).toBe(false);
    expect(shouldFetchHolidays({ fetchedAt: NOW - 1000, holidays: [] }, NOW)).toBe(false);
    expect(shouldFetchHolidays({ fetchedAt: NOW - HOLIDAY_RETRY_MS, holidays: [] }, NOW)).toBe(
      true,
    );
  });

  it("asks for next year's holidays too on New Year's Eve", () => {
    expect(nextDay("2026-12-31")).toBe("2027-01-01");
    expect(nextDay("2028-02-28")).toBe("2028-02-29");
    expect(holidayYears("2026-12-03")).toEqual([2026]);
    expect(holidayYears("2026-12-31")).toEqual([2026, 2027]);
  });
});

describe("fetch claims", () => {
  const days = [{ date: "2026-12-03", code: 0, tMax: 5, tMin: 0, rain: 0 }];
  it("holds off a second fetch while another request is fetching", () => {
    const stale = { fetchedAt: NOW - WEATHER_TTL_MS, days };
    expect(shouldFetchWeather({ ...stale, claimedAt: NOW - 1000 }, NOW)).toBe(false);
    expect(shouldFetchWeather({ ...stale, claimedAt: NOW - FETCH_CLAIM_MS }, NOW)).toBe(true);
    expect(shouldFetchWeather({ claimedAt: NOW - 1000 } as never, NOW)).toBe(false);
  });
  it("treats a claim-only holiday doc as not fetched yet", () => {
    expect(shouldFetchHolidays({ claimedAt: NOW - 1000 }, NOW)).toBe(false);
    expect(shouldFetchHolidays({ claimedAt: NOW - FETCH_CLAIM_MS }, NOW)).toBe(true);
    expect(shouldFetchHolidays({ fetchedAt: 0, holidays: [], claimedAt: NOW - 1000 }, NOW)).toBe(
      false,
    );
  });
});

describe("buildBuddyLocal", () => {
  const days = [
    { date: "2026-12-24", code: 71, tMax: -2, tMin: -8, rain: 80 },
    { date: "2026-12-25", code: 0, tMax: 3, tMin: -5, rain: 0 },
  ];
  const holidays = [{ date: "2026-12-25", name: "Christmas Day" }];

  it("picks out today and tomorrow, in the person's own day", () => {
    expect(buildBuddyLocal({ today: "2026-12-24", days, holidays })).toEqual({
      weather: {
        today: { sky: "snow", temp: "freezing", wet: true },
        tomorrow: { sky: "clear", temp: "cold", wet: false },
      },
      holiday: { tomorrow: "Christmas Day" },
    });
  });

  it("leaves out what it doesn't have", () => {
    expect(buildBuddyLocal({ today: "2026-12-10", days, holidays })).toEqual({});
    expect(buildBuddyLocal({ today: "2026-12-25", days: [], holidays })).toEqual({
      holiday: { today: "Christmas Day" },
    });
  });
});

describe("forecasts across midnight", () => {
  // Fetched at 23:45 on Monday the 7th (place time): Monday, Tuesday and Wednesday.
  const days = ["2026-12-07", "2026-12-08", "2026-12-09"].map((date) => ({
    date,
    code: 0,
    tMax: 5,
    tMin: 0,
    rain: 0,
  }));
  const fetchedAt = NOW - 75 * 60 * 1000; // an hour and a quarter ago

  it("still serves a forecast fetched before midnight that covers the new tomorrow", () => {
    expect(weatherFresh({ fetchedAt, days }, NOW, ["2026-12-08", "2026-12-09"])).toBe(true);
  });

  it("refetches one that doesn't, however recent", () => {
    const twoDays = days.slice(0, 2);
    expect(weatherFresh({ fetchedAt, days: twoDays }, NOW, ["2026-12-08", "2026-12-09"])).toBe(
      false,
    );
    expect(
      shouldFetchWeather({ fetchedAt, days: twoDays }, NOW, ["2026-12-08", "2026-12-09"]),
    ).toBe(true);
  });
});

describe("fetch allowances", () => {
  const day = utcDay(NOW);

  it("lets an account set off fetches for a few cells a day", () => {
    let doc: { day: string; cells: string[] } | undefined;
    for (const cell of ["a", "b", "c"]) {
      const { allowed, next } = userCellAllowed(doc, day, cell);
      expect(allowed).toBe(true);
      doc = next ?? doc;
    }
    expect(userCellAllowed(doc, day, "d")).toEqual({ allowed: false, next: null });
    // A cell it already has is fine, without booking anything new.
    expect(userCellAllowed(doc, day, "b")).toEqual({ allowed: true, next: null });
    // A new day starts over.
    expect(userCellAllowed(doc, "2026-12-04", "d").allowed).toBe(true);
  });

  it("stops at the day's overall budget", () => {
    expect(takeWeatherBudget(undefined, 2)).toEqual({ allowed: true, count: 1 });
    expect(takeWeatherBudget({ count: 1 }, 2)).toEqual({ allowed: true, count: 2 });
    expect(takeWeatherBudget({ count: 2 }, 2)).toEqual({ allowed: false, count: 2 });
  });
});
