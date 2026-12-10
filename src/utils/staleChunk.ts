import { isNative, storage } from "@/platform";

// A tab still running an older build asks for a lazy chunk (EmojiPickerPanel, admin)
// by the file name that build knew. A later deploy has replaced it, so the hosting
// catch-all answers with index.html and the import fails ("'text/html' is not a valid
// JavaScript MIME type", "Failed to fetch dynamically imported module"). The failure
// reaches the app-wide ErrorBoundary and the whole page is replaced, so reload once into
// the current build instead. The ErrorBoundary has already unmounted the page, so a
// reload loses nothing more. Vite fires vite:preloadError for every failed lazy import.

/** When this device last reloaded for a missing chunk (ms since epoch). */
export const CHUNK_RELOAD_KEY = "ML__chunk_reload_at";

/** No second reload within this window: a chunk still missing after a fresh load is a
 * broken deploy, and the ErrorBoundary's refresh prompt is better than a reload loop. */
export const CHUNK_RELOAD_COOLDOWN_MS = 60_000;

export const shouldReloadForStaleChunk = ({
  lastReloadAt,
  now,
  cooldownMs = CHUNK_RELOAD_COOLDOWN_MS,
}: {
  lastReloadAt: string | null;
  now: number;
  cooldownMs?: number;
}): boolean => {
  const last = Number(lastReloadAt);
  if (!lastReloadAt || !Number.isFinite(last)) return true;
  // A stamp from the future (clock changed) shouldn't block reloads for good.
  return now - last >= cooldownMs || now < last;
};

/** Call once at boot. Web only: native builds carry every chunk inside the app. */
export const installStaleChunkRecovery = (reload: () => void = () => window.location.reload()) => {
  if (typeof window === "undefined" || isNative()) return;
  window.addEventListener("vite:preloadError", () => {
    const now = Date.now();
    if (!shouldReloadForStaleChunk({ lastReloadAt: storage.get(CHUNK_RELOAD_KEY), now })) return;
    // Without a stamp there's no loop guard, so leave it to the ErrorBoundary.
    if (!storage.set(CHUNK_RELOAD_KEY, String(now))) return;
    reload();
  });
};
