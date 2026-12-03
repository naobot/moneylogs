/**
 * Pure rules for a social log's invite link (logInviteLinks.ts), free of the SDK for root
 * Vitest.
 *
 * A log has one invite code at a time, at log_invites/{code} → { logId }, written only by
 * the server. The link /g/{logId}/join/{code} lets anyone with an account join while the
 * log has room and hasn't ended, whoever can see the log (log_groups.visibility): sharing
 * the link is the invitation. Knowing the log's id alone isn't enough to join any more.
 * A friend invited through the app (a `log_invite` notification in their inbox) joins
 * through /g/{logId}/invite with no code: that notification is their invitation.
 */
import { INVITE_CODE_LENGTH } from "./invitesPlan";

const DOC_ID = /^[A-Za-z0-9_-]{1,128}$/;
const CODE = new RegExp(`^[A-Za-z0-9_-]{${INVITE_CODE_LENGTH}}$`);

export type LogInviteRequest = { logId: string; code?: string };

/** `{ logId, code? }`, or null if malformed. A malformed code is no code at all. */
export const parseLogInviteRequest = (data: unknown): LogInviteRequest | null => {
  if (!data || typeof data !== "object") return null;
  const { logId, code } = data as Record<string, unknown>;
  if (typeof logId !== "string" || !DOC_ID.test(logId)) return null;
  return typeof code === "string" && CODE.test(code) ? { logId, code } : { logId };
};

/** `{ logId, reset? }` for getLogInviteCode, or null if malformed. */
export const parseCodeRequest = (data: unknown): { logId: string; reset: boolean } | null => {
  if (!data || typeof data !== "object") return null;
  const { logId, reset } = data as Record<string, unknown>;
  if (typeof logId !== "string" || !DOC_ID.test(logId)) return null;
  return { logId, reset: reset === true };
};

/** Where someone opening a join link stands. */
export type JoinState =
  /** Already in: the link just opens the log. */
  | "member"
  /** No working invitation: an unknown, reset or missing code (and no invite in their inbox). */
  | "invalid"
  | "ended"
  | "full"
  /** Free to join. */
  | "open";

export type JoinFacts = {
  /** The log exists and isn't being deleted. */
  exists: boolean;
  isMember: boolean;
  /** The code given is this log's current one. */
  codeMatches: boolean;
  /** A `log_invite` notification for this log is in the caller's inbox. */
  invitedInApp: boolean;
  ended: boolean;
  memberCount: number;
  maxParticipants: number;
};

/**
 * What opening the link means. Members come first (their old links still take them in),
 * then whether they were invited at all, so nothing about a log (even that it's full) is
 * told to someone without an invitation.
 */
export const joinState = (f: JoinFacts): JoinState => {
  if (!f.exists) return "invalid";
  if (f.isMember) return "member";
  if (!f.codeMatches && !f.invitedInApp) return "invalid";
  if (f.ended) return "ended";
  if (f.memberCount >= f.maxParticipants) return "full";
  return "open";
};

/** What the join page may show: the log's name and room only to someone invited. */
export type JoinPreview =
  | { state: "invalid" }
  | { state: Exclude<JoinState, "invalid">; title: string; memberCount: number; spotsLeft: number };

export const joinPreview = (f: JoinFacts, title: string): JoinPreview => {
  const state = joinState(f);
  if (state === "invalid") return { state };
  return {
    state,
    title,
    memberCount: f.memberCount,
    spotsLeft: Math.max(0, f.maxParticipants - f.memberCount),
  };
};
