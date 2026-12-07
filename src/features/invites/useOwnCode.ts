import { useEffect, useState } from "react";

import { useConfirmEmail } from "@/features/account/confirmEmail/confirmEmailContext";
import { useToastContext } from "@/hooks/useToastContext";
import { isEmailUnconfirmedError } from "@/utils/confirmedEmail";
import { reportError } from "@/utils/reportError";

type OwnCodeOptions = {
  /** Fetch the code; `true` retires the old one for a new one. */
  get: (reset?: boolean) => Promise<string>;
  /** For error reports: get_invite_code, reset_invite_code… */
  actions: { get: string; reset: string };
  /** The window.confirm question before resetting. */
  resetQuestion: string;
  /** Toast once a new one is ready. */
  resetDone: string;
};

/**
 * One of your own shareable codes (the invite link, the friend code), made on first view.
 * Needs a confirmed email: until then there's nothing to fetch, just the way to confirm.
 * If the server says "confirm first" though the app thought you had (a stale account),
 * it asks, and tries again once you have.
 */
export const useOwnCode = ({ get, actions, resetQuestion, resetDone }: OwnCodeOptions) => {
  const { showToast } = useToastContext();
  const { confirmed, ensureConfirmed } = useConfirmEmail();
  const [code, setCode] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [serverUnconfirmed, setServerUnconfirmed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    if (!confirmed) return;
    let live = true;
    get()
      .then((c) => live && setCode(c))
      .catch((error) => {
        if (isEmailUnconfirmedError(error)) {
          if (live) setServerUnconfirmed(true);
          return;
        }
        reportError(error, { feature: "friends", action: actions.get });
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
    // `get` and `actions` are fixed per caller.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [confirmed, attempt]);

  const confirmThenRetry = async () => {
    // After a server rejection the cached "confirmed" can't be trusted: check again.
    if (!(await ensureConfirmed({ recheck: serverUnconfirmed }))) return;
    setServerUnconfirmed(false);
    setAttempt((n) => n + 1);
  };

  const reset = async () => {
    if (!window.confirm(resetQuestion)) return;
    setResetting(true);
    try {
      setCode(await get(true));
      showToast(resetDone, "success");
    } catch (error) {
      if (isEmailUnconfirmedError(error)) {
        setServerUnconfirmed(true);
        return;
      }
      reportError(error, { feature: "friends", action: actions.reset });
      showToast("That didn't work. Please try again.");
    } finally {
      setResetting(false);
    }
  };

  return {
    code,
    failed,
    /** No code until they confirm (or save a guest account). */
    needsConfirm: !confirmed || serverUnconfirmed,
    confirmThenRetry,
    reset,
    resetting,
  };
};
