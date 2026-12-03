/**
 * Pure helpers for revokeLogImageLinks: when a log becomes more private, each of its
 * images gets a new download token (old ones stop working) and the posts that link to
 * them are rewritten to the new links.
 */

/** Old → new for each token or link. Tokens are random UUIDs, so plain replacement is safe. */
export type LinkReplacements = ReadonlyMap<string, string>;

/** The download tokens Storage keeps in a file's metadata (comma-separated). */
export const downloadTokensOf = (metadata: unknown): string[] => {
  const raw = (metadata as { firebaseStorageDownloadTokens?: unknown } | undefined)
    ?.firebaseStorageDownloadTokens;
  return typeof raw === "string"
    ? raw
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean)
    : [];
};

export const rewriteLinks = (text: string, replacements: LinkReplacements): string => {
  let out = text;
  for (const [from, to] of replacements) {
    if (from) out = out.split(from).join(to);
  }
  return out;
};

/** The fields of a post to update, or null when none of its links changed. */
export const rewritePost = (
  post: { content?: unknown; images?: unknown },
  replacements: LinkReplacements,
): { content?: string; images?: string[] } | null => {
  const update: { content?: string; images?: string[] } = {};
  if (typeof post.content === "string") {
    const content = rewriteLinks(post.content, replacements);
    if (content !== post.content) update.content = content;
  }
  if (Array.isArray(post.images)) {
    const images = post.images.map((url) =>
      typeof url === "string" ? rewriteLinks(url, replacements) : url,
    );
    if (images.some((url, i) => url !== (post.images as unknown[])[i])) {
      update.images = images as string[];
    }
  }
  return Object.keys(update).length ? update : null;
};
