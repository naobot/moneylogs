import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import dayjs from "@/utils/configuredDayjs";
import { initDisplayPrefs, setDisplayPrefs } from "@/utils/displayPrefs";
import Snowfall from "../Snowfall";
import { FLAKES } from "../snowFlakes";
import { isSnowSeason, snowHemisphere } from "../snowSeason";

const currentUser = vi.hoisted(() => ({ user: undefined as Record<string, unknown> | undefined }));
vi.mock("@/contexts/currentUserContextObject", () => ({ useMaybeCurrentUser: () => currentUser }));

describe("isSnowSeason", () => {
  it.each([
    ["2026-12-20", false],
    ["2026-12-21", true],
    ["2026-12-31", true],
    ["2027-01-15", true],
    ["2027-02-21", true],
    ["2027-02-22", false],
    ["2027-07-01", false],
    ["2027-11-30", false],
  ])("%s → %s in the north", (date, expected) => {
    expect(isSnowSeason(dayjs(date), "north")).toBe(expected);
  });

  it("never snows down south, where it's summer", () => {
    expect(isSnowSeason(dayjs("2027-01-15"), "south")).toBe(false);
  });
});

describe("snowHemisphere", () => {
  const kyoto = {
    timezone: "Asia/Tokyo",
    timezonePlace: "Kyoto, Japan",
    placeKey: "Kyoto, Japan|Asia/Tokyo",
  };

  it("goes by the saved city's latitude first", () => {
    expect(snowHemisphere({ ...kyoto, placeCoords: { lat: 35, lon: 135.8 } }, undefined)).toBe(
      "north",
    );
    // A city whose zone the list doesn't know as southern still counts by latitude.
    expect(
      snowHemisphere(
        {
          timezone: "Asia/Jakarta",
          timezonePlace: "Jakarta, Indonesia",
          placeKey: "Jakarta, Indonesia|Asia/Jakarta",
          placeCoords: { lat: -6.2, lon: 106.8 },
        },
        "Europe/London",
      ),
    ).toBe("south");
  });

  it("ignores coordinates left behind by a changed city", () => {
    const stale = { ...kyoto, placeKey: "Sydney, Australia|Australia/Sydney" };
    expect(snowHemisphere({ ...stale, placeCoords: { lat: -33.9, lon: 151.2 } }, undefined)).toBe(
      "north",
    );
  });

  it("falls back to the account's timezone, then the device's", () => {
    expect(snowHemisphere({ timezone: "Australia/Sydney" }, "Europe/London")).toBe("south");
    expect(snowHemisphere({ timezone: "America/Toronto" }, "Australia/Sydney")).toBe("north");
    expect(snowHemisphere(undefined, "Pacific/Auckland")).toBe("south");
    expect(snowHemisphere(undefined, "Europe/Paris")).toBe("north");
    expect(snowHemisphere(undefined, undefined)).toBe("north");
  });
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("Snowfall", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    window.localStorage.clear();
    initDisplayPrefs();
    container = document.createElement("div");
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    vi.useRealTimers();
    vi.unstubAllEnvs();
    currentUser.user = undefined;
  });

  const render = () => act(() => root.render(<Snowfall />));

  const at = (date: string) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(`${date}T12:00:00`));
  };

  it("snows by default in season, hidden from screen readers", () => {
    at("2027-01-10");
    currentUser.user = { timezone: "Europe/London" };
    render();
    const snow = container.querySelector(".Snowfall");
    expect(snow).toHaveAttribute("aria-hidden", "true");
    expect(snow?.children).toHaveLength(FLAKES.length);
  });

  it("stops when switched off in Display", () => {
    at("2027-01-10");
    render();
    act(() => setDisplayPrefs({ snow: "off" }));
    expect(container.querySelector(".Snowfall")).toBeNull();
  });

  it("doesn't snow for someone in the southern hemisphere", () => {
    at("2027-01-10");
    currentUser.user = { timezone: "Australia/Melbourne" };
    render();
    expect(container.querySelector(".Snowfall")).toBeNull();
  });

  it("snows for a signed-in northerner", () => {
    at("2027-01-10");
    currentUser.user = { timezone: "America/Toronto" };
    render();
    expect(container.querySelector(".Snowfall")).not.toBeNull();
  });

  it("snows all year on a preview build, unless switched off", () => {
    vi.stubEnv("VITE_FIREBASE_ENV", "preview");
    at("2027-07-01");
    currentUser.user = { timezone: "Australia/Melbourne" };
    render();
    expect(container.querySelector(".Snowfall")).not.toBeNull();
    act(() => setDisplayPrefs({ snow: "off" }));
    expect(container.querySelector(".Snowfall")).toBeNull();
  });

  it("never snows out of season", () => {
    at("2027-03-01");
    render();
    expect(container.querySelector(".Snowfall")).toBeNull();
  });

  it("starts every flake part-way down so the screen begins full", () => {
    for (const flake of FLAKES) {
      expect(flake.offset).toBeGreaterThanOrEqual(0);
      expect(flake.offset).toBeLessThanOrEqual(flake.duration);
      expect(flake.left).toBeGreaterThanOrEqual(0);
      expect(flake.left).toBeLessThanOrEqual(100);
    }
  });
});
