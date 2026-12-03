/**
 * Who can see a social log (log_groups.visibility), set by its creator in Manage, the way
 * a shared document's "general access" works. firestore.rules (canViewLog) enforces it on
 * the log, its posts, comments and analytics progress; members always see their log.
 * Logs from before the setting existed have none, which means "link", as they always were.
 */
export type LogVisibility = "link" | "signed_in" | "members";

export const LOG_VISIBILITIES: readonly LogVisibility[] = ["link", "signed_in", "members"];

export const DEFAULT_LOG_VISIBILITY: LogVisibility = "link";

/** The log's setting, read defensively: anything unknown counts as the default. */
export const logVisibility = (log: { visibility?: unknown } | null | undefined): LogVisibility =>
  LOG_VISIBILITIES.includes(log?.visibility as LogVisibility)
    ? (log!.visibility as LogVisibility)
    : DEFAULT_LOG_VISIBILITY;

export const VISIBILITY_COPY: Record<LogVisibility, { label: string; description: string }> = {
  link: {
    label: "Anyone with the link",
    description: "Anyone who has the log's address can read it, signed in or not.",
  },
  signed_in: {
    label: "People signed in to moneylogs",
    description: "Anyone with an account and the log's address can read it.",
  },
  members: {
    label: "Only members",
    description: "Only people who've joined can read it.",
  },
};

/**
 * Why someone the rules turned away can't see a log, for the panel they see instead:
 * `sign_in` when signing in with an account would let them in, else `members_only`.
 * Only the log's setting tells these apart, and a refused reader can't read it, so this
 * goes by who they are: anyone without an account is asked to sign in first.
 */
export type NoAccessReason = "sign_in" | "members_only";

export const noAccessReason = (viewer: { hasAccount: boolean }): NoAccessReason =>
  viewer.hasAccount ? "members_only" : "sign_in";
