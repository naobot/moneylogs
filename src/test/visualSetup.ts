import { vi } from "vite-plus/test";

/**
 * Winter snow (useSnowSeason) depends on today's date, so screens that show it would
 * change their snapshots every 21 Dec and 21 Feb. Visual tests are out of season; one that
 * wants the app snowing sets `globalThis.__SNOW_SEASON__ = true` (and unsets it after).
 */
vi.mock("@/components/useSnowSeason", () => ({
  useSnowSeason: () => (globalThis as { __SNOW_SEASON__?: boolean }).__SNOW_SEASON__ === true,
}));
