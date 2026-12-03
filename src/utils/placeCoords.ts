import { deleteField, FieldValue } from "firebase/firestore";
import type { Place } from "./citySearch";
import { reportError } from "./reportError";

/** A city's position, rounded to 0.1° (~10 km): enough for its weather, no finer. */
export type PlaceCoords = { lat: number; lon: number };

/** What a saved city adds to the (private) user doc, for the buddy's weather and holidays. */
export type PlaceFields = { placeCoords: PlaceCoords; placeCountry: string };

/** Raw shape of src/data/city-coords.json: [lat×10, lon×10], parallel to CityData.rows. */
export type CityCoordsData = [number, number][];

export const coordsAt = (data: CityCoordsData, row: number): PlaceCoords | null => {
  const pair = data[row];
  if (!pair) return null;
  return { lat: pair[0] / 10, lon: pair[1] / 10 };
};

/** The fields a picked place sets; null for a bare zone (clear them). Pure. */
export const placeFieldsFrom = (place: Place, data: CityCoordsData): PlaceFields | null => {
  if (place.kind !== "city" || place.row === undefined || !place.countryCode) return null;
  const placeCoords = coordsAt(data, place.row);
  return placeCoords ? { placeCoords, placeCountry: place.countryCode } : null;
};

let coordsPromise: Promise<CityCoordsData> | null = null;

/**
 * The coordinates are their own lazy chunk (~130 KB gz), loaded only when a city is saved,
 * never for search or the buddy. A failed load is forgotten so the next try refetches.
 */
const loadCoords = (): Promise<CityCoordsData> => {
  coordsPromise ??= import("@/data/city-coords.json")
    .then((mod) => mod.default as unknown as CityCoordsData)
    .catch((err: unknown) => {
      coordsPromise = null;
      throw err;
    });
  return coordsPromise;
};

/** The fields to save for a picked place: null for a bare zone. */
export const loadPlaceFields = async (place: Place): Promise<PlaceFields | null> =>
  place.kind === "city" && place.row !== undefined
    ? placeFieldsFrom(place, await loadCoords())
    : null;

/**
 * For saving: the picked place's fields, or null to clear them. If the coordinates can't
 * load, they're cleared rather than left pointing at the previous city; the save goes on.
 */
export const placeFieldsForSave = (place: Place): Promise<PlaceFields | null> =>
  loadPlaceFields(place).catch((err: unknown) => {
    reportError(err, { feature: "profile", action: "load_place_coords", level: "warning" });
    return null;
  });

/**
 * The user-doc writes for a place's coordinates and country (the buddy's weather and
 * holidays). Cleared with the place; left alone when no new place was picked.
 */
export const placeFieldsPatch = (
  timezonePlace: string | undefined,
  placeFields: PlaceFields | null | undefined,
): { placeCoords?: PlaceCoords | FieldValue; placeCountry?: string | FieldValue } => {
  if (!timezonePlace || placeFields === null) {
    return { placeCoords: deleteField(), placeCountry: deleteField() };
  }
  return placeFields ?? {};
};
