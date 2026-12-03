import { describe, it, expect } from "vite-plus/test";
import { buildPlaceIndex, CityData, Place, searchPlaces } from "@/utils/citySearch";
import {
  boundPlace,
  CityCoordsData,
  coordsAt,
  placeFieldsFrom,
  placeFieldsPatch,
} from "@/utils/placeCoords";
import realData from "@/data/cities.json";
import realCoords from "@/data/city-coords.json";

const cities = realData as unknown as CityData;
const coords = realCoords as unknown as CityCoordsData;

describe("city coordinates", () => {
  it("line up with the city rows", () => {
    expect(coords.length).toBe(cities.rows.length);
    const index = buildPlaceIndex(cities, []);
    const near = (query: string, lat: number, lon: number) => {
      const [place] = searchPlaces(index, query, 1);
      const fields = placeFieldsFrom(place, coords)!;
      expect(Math.abs(fields.placeCoords.lat - lat)).toBeLessThan(0.5);
      expect(Math.abs(fields.placeCoords.lon - lon)).toBeLessThan(0.5);
      return fields;
    };
    const kyoto = near("Kyoto, Japan", 35.0, 135.75);
    expect(kyoto.placeCountry).toBe("JP");
    expect(kyoto.placeKey).toBe("Kyoto, Japan|Asia/Tokyo");
    expect(near("Toronto", 43.7, -79.4).placeCountry).toBe("CA");
    expect(near("Sydney, Australia", -33.9, 151.2).placeCountry).toBe("AU");
  });

  it("are rounded to a tenth of a degree", () => {
    expect(coordsAt([[351, -797]], 0)).toEqual({ lat: 35.1, lon: -79.7 });
    expect(coordsAt([], 3)).toBeNull();
  });

  it("aren't there for a bare zone", () => {
    const zone: Place = { kind: "zone", name: "UTC", timezone: "UTC" };
    expect(placeFieldsFrom(zone, [[1, 2]])).toBeNull();
  });
});

describe("placeFieldsPatch", () => {
  const fields = {
    placeCoords: { lat: 35, lon: 135.8 },
    placeCountry: "JP",
    placeKey: "Kyoto, Japan|Asia/Tokyo",
  };

  it("saves a picked city's fields", () => {
    expect(placeFieldsPatch("Kyoto, Japan", fields)).toEqual(fields);
  });

  it("leaves them alone when nothing new was picked", () => {
    expect(placeFieldsPatch("Kyoto, Japan", undefined)).toEqual({});
  });

  it("clears them with the place, or for a bare zone", () => {
    expect(Object.keys(placeFieldsPatch(undefined, fields))).toEqual([
      "placeCoords",
      "placeCountry",
      "placeKey",
    ]);
    expect(Object.keys(placeFieldsPatch("Kyoto, Japan", null))).toEqual([
      "placeCoords",
      "placeCountry",
      "placeKey",
    ]);
  });
});

describe("boundPlace", () => {
  const user = {
    timezone: "Asia/Tokyo",
    timezonePlace: "Kyoto, Japan",
    placeCoords: { lat: 35, lon: 135.8 },
    placeCountry: "JP",
    placeKey: "Kyoto, Japan|Asia/Tokyo",
  };

  it("uses coordinates saved for the city on file", () => {
    expect(boundPlace(user)).toEqual({ coords: { lat: 35, lon: 135.8 }, country: "JP" });
  });

  it("ignores ones an older client left behind", () => {
    expect(boundPlace({ ...user, timezonePlace: undefined, timezone: "UTC" })).toBeNull();
    expect(boundPlace({ ...user, timezonePlace: "Osaka, Japan" })).toBeNull();
    expect(boundPlace({ ...user, placeKey: undefined })).toBeNull();
    expect(boundPlace(null)).toBeNull();
  });
});
