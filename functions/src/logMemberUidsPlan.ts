/**
 * `log_groups.memberUids` mirrors `members` as auth uids. Members are users/ doc
 * references, and rules can't match a caller's uid against those without a read per
 * member, so access checks (visibility "members") and the dashboard's list query use
 * this copy instead. `members` stays the source of truth: syncLogMemberUids rebuilds the
 * copy from it on every write, so clients (old app builds included) never write it.
 */

/** The users/ doc ids in a log's `members`, in order, skipping anything malformed. */
export const memberDocIds = (members: unknown): string[] =>
  (Array.isArray(members) ? members : [])
    .map((ref) => (ref && typeof ref === "object" ? (ref as { id?: unknown }).id : null))
    .filter((id): id is string => typeof id === "string" && id.length > 0);

/**
 * The `memberUids` to write, or null when the stored list already holds exactly these
 * uids (order doesn't matter), so the trigger's own write doesn't trigger another.
 */
export const memberUidsUpdate = (stored: unknown, resolved: (string | null)[]): string[] | null => {
  const next = [...new Set(resolved.filter((uid): uid is string => !!uid))];
  const current = Array.isArray(stored) ? stored : null;
  if (current && current.length === next.length && next.every((uid) => current.includes(uid))) {
    return null;
  }
  return next;
};
