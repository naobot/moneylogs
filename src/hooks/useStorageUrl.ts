import { useEffect, useState, useSyncExternalStore } from "react";
import { storageImagePath } from "@/utils/storageImages";

// The same bucket firebase-config uses. Firebase itself is only loaded for a lookup, so
// rendering markdown (everywhere) doesn't pull the whole client in.
const BUCKET: string | undefined = import.meta.env.VITE_FIREBASE_STORAGE_BUCKET;

/**
 * Who the lookups are for. A link is only good for the person storage.rules gave it to,
 * so everything looked up belongs to one account (or to nobody signed in): when that
 * changes in this tab (sign-out, then someone else), the cache is dropped and every
 * image asks again as the new person. Watched from the first lookup on.
 */
let account = "?";
const accountListeners = new Set<() => void>();
let watching = false;

const watchAccount = () => {
  if (watching) return;
  watching = true;
  void Promise.all([import("firebase/auth"), import("@/config/firebase-config")]).then(
    ([{ onAuthStateChanged }, { auth }]) =>
      onAuthStateChanged(auth, (user) => setAccount(user?.uid ?? "signed-out")),
  );
};

/** Exported for tests; the app sets it only through the auth listener above. */
export const setAccount = (next: string) => {
  if (next === account) return;
  account = next;
  current.clear();
  accountListeners.forEach((listener) => listener());
};

const subscribeToAccount = (listener: () => void) => {
  accountListeners.add(listener);
  return () => {
    accountListeners.delete(listener);
  };
};

/** One lookup per account and image path while the page is open; a failed one is retried. */
const current = new Map<string, Promise<string>>();

const currentUrl = (key: string, path: string): Promise<string> => {
  watchAccount();
  let pending = current.get(key);
  if (!pending) {
    pending = Promise.all([import("firebase/storage"), import("@/config/firebase-config")]).then(
      ([{ getDownloadURL, ref }, { storage }]) => getDownloadURL(ref(storage, path)),
    );
    current.set(key, pending);
    pending.catch(() => current.delete(key));
  }
  return pending;
};

/**
 * The link to show for a saved one. For the log's own images (utils/storageImages) it's
 * looked up fresh by path, so a token handed out before the log went private stops
 * mattering, and drafts or edits holding an old link still work; until the answer,
 * `url` is undefined. If the lookup fails (an older image with no token, or offline),
 * the saved link is used: never more than the post already gave. Anything else is
 * returned as it is. `retry` asks again (the token changed while the page was open).
 * A lookup belongs to the account it was made for: after a change of account it isn't
 * shown, and the image asks again.
 */
export const useStorageUrl = (saved: string | undefined) => {
  const path = saved ? storageImagePath(saved, BUCKET) : null;
  const who = useSyncExternalStore(
    subscribeToAccount,
    () => account,
    // Rendering to a string (tests): no account is known.
    () => account,
  );
  const key = path ? `${who}|${path}` : null;
  const [resolved, setResolved] = useState<{ for: string; url: string } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!key || !path || !saved) return;
    let cancelled = false;
    currentUrl(key, path)
      .then((url) => !cancelled && setResolved({ for: key, url }))
      .catch(() => !cancelled && setResolved({ for: key, url: saved }));
    return () => {
      cancelled = true;
    };
  }, [key, path, saved, attempt]);

  const retry = () => {
    if (!key || attempt > 0) return;
    current.delete(key);
    setAttempt(1);
  };
  if (!key) return { url: saved, isStorage: false, retry };
  return { url: resolved?.for === key ? resolved.url : undefined, isStorage: true, retry };
};
