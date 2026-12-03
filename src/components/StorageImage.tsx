import { ImgHTMLAttributes, useEffect, useState } from "react";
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
 * An image from a post (its text or its processed photos). For the log's own images the
 * link is looked up fresh by path (utils/storageImages), so a token handed out before
 * the log went private stops mattering, and drafts or edits holding an old link still
 * show. If the lookup fails (an older image with no token, or offline), the saved link
 * is used: never more than the post already gave.
 */
export const StorageImage = ({ src, ...props }: ImgHTMLAttributes<HTMLImageElement>) => {
  const path = typeof src === "string" ? storageImagePath(src, BUCKET) : null;
  const [resolved, setResolved] = useState<{ for: string; url: string } | null>(null);
  const [retried, setRetried] = useState(false);

  useEffect(() => {
    if (!path || typeof src !== "string") return;
    let cancelled = false;
    currentUrl(path)
      .then((url) => !cancelled && setResolved({ for: path, url }))
      .catch(() => !cancelled && setResolved({ for: path, url: src }));
    return () => {
      cancelled = true;
    };
  }, [path, src, retried]);

  if (!path) return <img src={src} {...props} />;
  // Nothing until the lookup answers, rather than a link that may have been revoked.
  if (resolved?.for !== path) return null;
  return (
    <img
      src={resolved.url}
      {...props}
      onError={(e) => {
        // The token changed while the page was open (the log went private): ask once more.
        if (!retried) {
          current.delete(path);
          setRetried(true);
        }
        props.onError?.(e);
      }}
    />
  );
};

export default StorageImage;
