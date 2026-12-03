/**
 * Who may see a social log (log_groups.visibility), for server code: the same check as
 * canViewLog in firestore.rules and storage.rules, and src/utils/logVisibility.ts.
 * A missing or unknown setting means "link", as every log was before it existed.
 */
export type LogVisibility = "link" | "signed_in" | "members";

const RANK: Record<LogVisibility, number> = { link: 0, signed_in: 1, members: 2 };

export const logVisibilityOf = (log: { visibility?: unknown } | undefined): LogVisibility => {
  const v = log?.visibility;
  return v === "signed_in" || v === "members" ? v : "link";
};

/** The caller of a callable: their uid, and whether they're a guest (anonymous). */
export type Viewer = { uid: string; anonymous: boolean } | null;

export const canViewLogAs = (
  log: { visibility?: unknown; memberUids?: unknown } | undefined,
  viewer: Viewer,
): boolean => {
  const visibility = logVisibilityOf(log);
  if (visibility === "link") return true;
  if (visibility === "signed_in" && viewer && !viewer.anonymous) return true;
  return (
    !!viewer && Array.isArray(log?.memberUids) && (log.memberUids as unknown[]).includes(viewer.uid)
  );
};

/** The setting moved towards private (link → signed in → members): links may need revoking. */
export const visibilityNarrowed = (before: unknown, after: unknown): boolean =>
  RANK[logVisibilityOf({ visibility: after })] > RANK[logVisibilityOf({ visibility: before })];
