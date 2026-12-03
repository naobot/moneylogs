import { useEffect, useState } from "react";
import { storageImagePath } from "@/utils/storageImages";

// The same bucket firebase-config uses. Firebase itself is only loaded for a lookup, so
// rendering markdown (everywhere) doesn't pull the whole client in.
const BUCKET: string | undefined = import.meta.env.VITE_FIREBASE_STORAGE_BUCKET;

/** One lookup per image path while the page is open; a refused or failed one is retried. */
const current = new Map<string, Promise<string>>();

const currentUrl = (path: string): Promise<string> => {
  let pending = current.get(path);
  if (!pending) {
    pending = Promise.all([import("firebase/storage"), import("@/config/firebase-config")]).then(
      ([{ getDownloadURL, ref }, { storage }]) => getDownloadURL(ref(storage, path)),
    );
    current.set(path, pending);
    pending.catch(() => current.delete(path));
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
 */
export const useStorageUrl = (saved: string | undefined) => {
  const path = saved ? storageImagePath(saved, BUCKET) : null;
  const [resolved, setResolved] = useState<{ for: string; url: string } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!path || !saved) return;
    let cancelled = false;
    currentUrl(path)
      .then((url) => !cancelled && setResolved({ for: path, url }))
      .catch(() => !cancelled && setResolved({ for: path, url: saved }));
    return () => {
      cancelled = true;
    };
  }, [path, saved, attempt]);

  const retry = () => {
    if (!path || attempt > 0) return;
    current.delete(path);
    setAttempt(1);
  };
  if (!path) return { url: saved, isStorage: false, retry };
  return { url: resolved?.for === path ? resolved.url : undefined, isStorage: true, retry };
};
