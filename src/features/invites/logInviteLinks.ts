import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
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
 * The current code per log, shared by every place that shows the link (the invite sheet
 * stays mounted with the log while Manage opens over it), so a reset in one shows in
 * all of them at once instead of leaving a retired link on screen.
 */
const sharedCodes = new Map<string, string>();
const codeListeners = new Set<() => void>();

export const setSharedLogInviteCode = (logId: string, code: string) => {
  sharedCodes.set(logId, code);
  codeListeners.forEach((listener) => listener());
};

export const sharedLogInviteCode = (logId: string): string | undefined => sharedCodes.get(logId);

const subscribeToCodes = (listener: () => void) => {
  codeListeners.add(listener);
  return () => {
    codeListeners.delete(listener);
  };
};

/**
 * The log's shareable invite link while `enabled` (a member has the invite sheet or
 * Manage open). Each opening asks the server again and shows no link until it answers:
 * the creator may have reset it since, here or on another device. `reset` swaps in a
 * new code, which every open view picks up.
 */
export const useLogInviteLink = (logId: string | undefined, enabled: boolean) => {
  const code = useSyncExternalStore(subscribeToCodes, () =>
    logId ? sharedCodes.get(logId) : undefined,
  );
  // Which opening has heard back from the server. Closing forgets it, so the next
  // opening waits for a fresh answer rather than showing a link that may be retired.
  const [opening, setOpening] = useState(0);
  const [freshFor, setFreshFor] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [wasEnabled, setWasEnabled] = useState(enabled);
  if (enabled !== wasEnabled) {
    setWasEnabled(enabled);
    if (enabled) {
      setOpening((n) => n + 1);
      setFailed(false);
    }
  }

  useEffect(() => {
    if (!logId || !enabled) return;
    let cancelled = false;
    getLogInviteCode(logId)
      .then((next) => {
        if (cancelled) return;
        setSharedLogInviteCode(logId, next);
        setFreshFor(opening);
      })
      .catch((err) => {
        if (cancelled) return;
        reportError(err, { feature: "log_invites", action: "get_invite_link" });
        setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [logId, enabled, opening]);

  const reset = useCallback(async () => {
    if (!logId) return false;
    setResetting(true);
    try {
      setSharedLogInviteCode(logId, await getLogInviteCode(logId, true));
      track("reset_log_invite");
      return true;
    } catch (err) {
      reportError(err, { feature: "log_invites", action: "reset_invite_link" });
      return false;
    } finally {
      setResetting(false);
    }
  }, [logId]);

  const shown = enabled && freshFor === opening && code && logId ? code : undefined;
  return {
    url: shown && logId ? shareUrl(logJoinPath(logId, shown)) : undefined,
    failed,
    resetting,
    reset,
  };
};
