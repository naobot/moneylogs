import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import {
  CHUNK_RELOAD_COOLDOWN_MS,
  CHUNK_RELOAD_KEY,
  installStaleChunkRecovery,
  shouldReloadForStaleChunk,
} from "../staleChunk";

describe("shouldReloadForStaleChunk", () => {
  const now = 1_800_000_000_000;

  it("reloads when this device never reloaded for a chunk", () => {
    expect(shouldReloadForStaleChunk({ lastReloadAt: null, now })).toBe(true);
  });

  it("doesn't reload again within the cooldown", () => {
    expect(shouldReloadForStaleChunk({ lastReloadAt: String(now - 5_000), now })).toBe(false);
  });

  it("reloads again once the cooldown has passed", () => {
    const last = String(now - CHUNK_RELOAD_COOLDOWN_MS);
    expect(shouldReloadForStaleChunk({ lastReloadAt: last, now })).toBe(true);
  });

  it("ignores a garbled or future stamp", () => {
    expect(shouldReloadForStaleChunk({ lastReloadAt: "nope", now })).toBe(true);
    expect(shouldReloadForStaleChunk({ lastReloadAt: String(now + 60_000), now })).toBe(true);
  });
});

describe("installStaleChunkRecovery", () => {
  afterEach(() => localStorage.clear());

  it("reloads once on a failed lazy import, then leaves repeats to the ErrorBoundary", () => {
    const reload = vi.fn();
    installStaleChunkRecovery(reload);

    window.dispatchEvent(new Event("vite:preloadError", { cancelable: true }));
    expect(reload).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(CHUNK_RELOAD_KEY)).not.toBeNull();

    window.dispatchEvent(new Event("vite:preloadError", { cancelable: true }));
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
