import { useState } from "react";

import Field from "@/components/Field";
import "@/features/auth/AuthForm.scss";
import Button from "@/components/Button";
import AuthErrorMessage from "@/features/auth/components/AuthErrorMessage";
import useValidatePassword from "@/features/auth/hooks/useValidatePassword";
import { describePasswordRequirements } from "@/features/auth/passwordRequirements";
import { useCurrentUser } from "@/contexts";
import { getGuestSaveErrorMessage, isExpectedGuestSaveError, saveGuestAccount } from "../guest";
import { reportError } from "@/utils/reportError";
import TermsAgreement from "./TermsAgreement";
import { track } from "@/utils/analytics";

/**
 * A guest's email + password form: saves their account in place (same logs, same
 * everything), sends the confirmation email, then reloads so every screen sees a real
 * account.
 */
export const SaveGuestAccount = () => {
  const { user } = useCurrentUser();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const { isValid, status } = useValidatePassword(password);

  const save = async () => {
    if (!user?.id || pending) return;
    setPending(true);
    setError("");
    try {
      await saveGuestAccount(user.id, email.trim(), password);
      track("sign_up", { method: "guest" });
      // Stays pending through the reload.
      window.location.reload();
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (!isExpectedGuestSaveError(code)) {
        reportError(err, { feature: "account", action: "save_guest_account", toast: false });
      }
      setError(getGuestSaveErrorMessage(code));
      setPending(false);
    }
  };

  return (
    <form
      className="AuthForm SaveGuestAccount"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <Field
        type="email"
        autoComplete="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        label="email"
      />
      <Field
        type="password"
        autoComplete="new-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        label="password"
        hint={password ? describePasswordRequirements(status) : null}
      />
      <AuthErrorMessage message={error} />
      <Button
        onClick={() => void save()}
        text="Save account"
        disabled={!email.trim() || !password || !isValid || !user?.id}
        loading={pending}
        variant="primary"
        className="AuthForm__submit"
      />
      <TermsAgreement action="saving your account" />
    </form>
  );
};

export default SaveGuestAccount;
