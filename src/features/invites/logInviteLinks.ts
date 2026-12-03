import { useCallback, useEffect, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "@/config/firebase-config";
import { reportError } from "@/utils/reportError";
import { track } from "@/utils/analytics";
import { shareUrl } from "@/utils/shareUrl";

/**
 * A social log's invite link, /g/{logId}/join/{code} (functions/src/logInviteLinks.ts).
 * Whoever has it can join while there's room, however private the log is; resetting it
 * (the creator) retires the old link. Joining happens on the server.
 */

export type JoinPreview =
  | { state: "invalid" }
  | {
      state: "member" | "ended" | "full" | "open";
      title: string;
      memberCount: number;
      spotsLeft: number;
    };

const getCodeCallable = httpsCallable<{ logId: string; reset?: boolean }, { code: string }>(
  functions,
  "getLogInviteCode",
);
const previewCallable = httpsCallable<{ logId: string; code?: string }, JoinPreview>(
  functions,
  "previewLogInvite",
);
const joinCallable = httpsCallable<
  { logId: string; code?: string },
  { state: "joined" | "member" }
>(functions, "joinLog");

export const logJoinPath = (logId: string, code: string) => `/g/${logId}/join/${code}`;

export const getLogInviteCode = async (logId: string, reset = false) =>
  (await getCodeCallable(reset ? { logId, reset } : { logId })).data.code;

export const previewLogInvite = async (logId: string, code?: string) =>
  (await previewCallable(code ? { logId, code } : { logId })).data;

export const joinLog = async (logId: string, code?: string) =>
  (await joinCallable(code ? { logId, code } : { logId })).data;

/** Why joinLog refused, from the callable error: "full", "ended", or "invalid" (bad link). */
export const joinRefusal = (error: unknown): "full" | "ended" | "invalid" | null => {
  const err = error as { code?: unknown; details?: unknown } | null;
  if (err?.code === "functions/not-found") return "invalid";
  if (err?.code === "functions/failed-precondition") {
    const reason = (err.details as { reason?: unknown } | undefined)?.reason;
    if (reason === "full" || reason === "ended") return reason;
  }
  return null;
};

/**
 * The log's shareable invite link, fetched when `enabled` (a member opening the invite
 * sheet or Manage). `reset` swaps in a new code and retires the old link.
 */
export const useLogInviteLink = (logId: string | undefined, enabled: boolean) => {
  const [code, setCode] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    if (!logId || !enabled || code) return;
    let cancelled = false;
    getLogInviteCode(logId)
      .then((next) => {
        if (!cancelled) setCode(next);
      })
      .catch((err) => {
        if (cancelled) return;
        reportError(err, { feature: "log_invites", action: "get_invite_link" });
        setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [logId, enabled, code]);

  const reset = useCallback(async () => {
    if (!logId) return false;
    setResetting(true);
    try {
      setCode(await getLogInviteCode(logId, true));
      track("reset_log_invite");
      return true;
    } catch (err) {
      reportError(err, { feature: "log_invites", action: "reset_invite_link" });
      return false;
    } finally {
      setResetting(false);
    }
  }, [logId]);

  return {
    url: code && logId ? shareUrl(logJoinPath(logId, code)) : undefined,
    failed,
    resetting,
    reset,
  };
};
