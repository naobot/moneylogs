/**
 * Post images live in this app's Storage bucket under inline/{logId}/ (in a post's text)
 * and images/{logId}/ (processed photos). Their saved links carry a download token, and
 * a token outlives the log becoming private (revokeLogImageLinks gives each image a new
 * one then). So the app doesn't trust the saved token: it reads the file's path out of
 * the link and asks Storage for the current link, which storage.rules only give to
 * people who may see the log. Links to anything else are shown as they are.
 */

/**
 * The bucket path an image link points at, or null if it isn't one of the log's images.
 * Never throws: it runs while a post renders, and a bad link must only mean a broken
 * image.
 */
export const storageImagePath = (url: string, bucket: string | undefined): string | null => {
  if (!bucket) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  let path: string | null = null;
  // Download links (and the emulator's): /v0/b/{bucket}/o/{encoded path}?alt=media&token=…
  const prefix = `/v0/b/${bucket}/o/`;
  if (parsed.pathname.startsWith(prefix)) {
    try {
      path = decodeURIComponent(parsed.pathname.slice(prefix.length));
    } catch {
      return null;
    }
  } else if (
    // Images processed before token links: public objects at storage.googleapis.com.
    parsed.hostname === "storage.googleapis.com" &&
    parsed.pathname.startsWith(`/${bucket}/`)
  ) {
    try {
      path = decodeURIComponent(parsed.pathname.slice(bucket.length + 2));
    } catch {
      return null;
    }
  }
  if (!path || path.includes("..")) return null;
  return /^(inline|images)\/[^/]+\/.+/.test(path) ? path : null;
};
