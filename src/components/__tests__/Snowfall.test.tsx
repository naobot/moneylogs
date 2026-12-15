import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import dayjs from "@/utils/configuredDayjs";
import { initDisplayPrefs, setDisplayPrefs } from "@/utils/displayPrefs";
import Snowfall from "../Snowfall";
import { FLAKES, isSnowSeason } from "../snowSeason";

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
  ])("%s → %s", (date, expected) => {
    expect(isSnowSeason(dayjs(date))).toBe(expected);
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
  });

  const render = () => act(() => root.render(<Snowfall />));

  const at = (date: string) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(`${date}T12:00:00`));
  };

  it("snows by default in season, hidden from screen readers", () => {
    at("2027-01-10");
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
