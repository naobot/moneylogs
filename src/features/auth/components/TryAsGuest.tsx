import { useState } from "react";

import Button from "@/components/Button";
import AuthErrorMessage from "@/features/auth/components/AuthErrorMessage";
import { useRegisterNewUser } from "@/hooks/useRegisterNewUser";
import { reportError } from "@/utils/reportError";
import { track } from "@/utils/analytics";
import TermsAgreement from "./TermsAgreement";
import { startGuest } from "../guest";

// Guest sign-in turned off for the project: anonymous provider (or sign-up) disabled in
// the console. Older projects answer operation-not-allowed; Identity Platform projects,
// like production, answer admin-restricted-operation.
const GUEST_OFF_CODES = new Set(["auth/operation-not-allowed", "auth/admin-restricted-operation"]);

/** What to tell the person when a guest start fails, and whether Sentry should hear of it
 * (not for guest mode being off, nor for rate limiting: nothing to fix in the app). */
export const guestStartFailure = (code: string | undefined) => {
  const guestOff = !!code && GUEST_OFF_CODES.has(code);
  return {
    report: !guestOff && code !== "auth/too-many-requests",
    message: guestOff
      ? "Trying without an account isn't available right now. Please create an account instead."
      : "Couldn't start that just now. Please try again.",
  };
};

/** Start as a guest, then the welcome wizard like any new account. */
export const TryAsGuest = ({ size }: { size?: "sm" | "md" }) => {
  const { addNewUserFn } = useRegisterNewUser();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const start = async () => {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      await startGuest(addNewUserFn);
      track("try_as_guest");
      // A full load, like registration: every provider starts from the new account. It
      // replaces this page in the history, so Back doesn't lead to the sign-in forms.
      window.location.replace("/welcome");
    } catch (err) {
      const failure = guestStartFailure((err as { code?: string })?.code);
      if (failure.report) {
        reportError(err, { feature: "registration", action: "try_as_guest", toast: false });
      }
      setError(failure.message);
      setPending(false);
    }
  };

  return (
    <>
      <Button
        text="Try without an account"
        variant="secondary"
        size={size}
        loading={pending}
        onClick={() => void start()}
      />
      <AuthErrorMessage message={error} />
      <TermsAgreement action="continuing" />
    </>
  );
};

export default TryAsGuest;
