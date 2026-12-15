import { vi } from "vite-plus/test";

/**
 * Winter snow (useSnowSeason) depends on today's date, so screens that show it would
 * change their snapshots every 21 Dec and 21 Feb. Visual tests are out of season; one that
 * wants the app snowing sets `globalThis.__SNOW_SEASON__ = true` (and unsets it after).
 */
vi.mock("@/components/useSnowSeason", () => ({
  useSnowSeason: () => (globalThis as { __SNOW_SEASON__?: boolean }).__SNOW_SEASON__ === true,
}));

/** The same for the share card's Santa hat (1–21 December): `globalThis.__SANTA_HAT__`. */
vi.mock("@/features/share/santaHat", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/share/santaHat")>()),
  isSantaHatDay: () => (globalThis as { __SANTA_HAT__?: boolean }).__SANTA_HAT__ === true,
}));
