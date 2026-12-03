import { useState } from "react";
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signInWithEmailAndPassword,
  updateProfile,
} from "firebase/auth";
import { auth } from "@/config/firebase-config";
import useValidatePassword from "@/features/auth/hooks/useValidatePassword";
import { describePasswordRequirements } from "@/features/auth/passwordRequirements";
import { useRegisterNewUser } from "@/hooks/useRegisterNewUser";
import Field from "@/components/Field";
import "@/features/auth/AuthForm.scss";
import Button from "@/components/Button";
import AuthErrorMessage from "@/features/auth/components/AuthErrorMessage";
import {
  getRegistrationErrorMessage,
  isExpectedRegistrationError,
} from "@/features/auth/registrationErrors";
import { reportError, trackStep } from "@/utils/reportError";
import { placeholderDisplayName, welcomePath } from "@/features/auth/authRedirect";
import TermsAgreement from "./TermsAgreement";
import { track } from "@/utils/analytics";

const RegistrationHandler = ({ redirectTo }: { redirectTo?: string }) => {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [registrationPending, setRegistrationPending] = useState(false);
  const [registrationError, setRegistrationError] = useState("");
  const { isValid, status } = useValidatePassword(password);
  const { addNewUser } = useRegisterNewUser();

  const handleRegister = async () => {
    setRegistrationPending(true);
    setRegistrationError("");
    // Which step failed, for Sentry: only a failure at "user_doc" leaves an Auth account
    // without its user doc (made later by features/auth/ensureUserDoc.ts).
    let step: "auth_account" | "user_doc" | "after_user_doc" = "auth_account";

    try {
      const userCredential = await createUserWithEmailAndPassword(auth, email, password);
      const user = userCredential.user;
      trackStep("registration", "created auth account");
      step = "user_doc";

      // A placeholder until the welcome wizard asks for a real display name.
      const displayName = placeholderDisplayName(email);
      await addNewUser.mutate({
        userId: user.uid,
        displayName,
        email: email,
      });

      trackStep("registration", "created account");
      step = "after_user_doc";
      track("sign_up", { method: "email" });

      await sendEmailVerification(auth.currentUser!);
      await updateProfile(auth.currentUser!, { displayName });
      const loggedInUser = await signInWithEmailAndPassword(auth, email, password);

      // Stays pending through the full-page redirect: a second click would try to
      // register the same email again.
      if (loggedInUser.user) {
        // The welcome wizard sets up the profile, then carries on to where they were headed.
        window.location.href = welcomePath(redirectTo);
      } else {
        setRegistrationPending(false);
      }
    } catch (error: unknown) {
      const err = error as { code?: string; message?: string };
      setRegistrationPending(false);
      setRegistrationError(getRegistrationErrorMessage(err.code));
      if (isExpectedRegistrationError(err.code)) {
        console.log(`${err.code}: ${err.message}`);
      } else {
        reportError(error, {
          feature: "registration",
          action: "register",
          tags: { step },
          toast: false,
        });
      }
    }
  };

  return (
    <div className="AuthForm Registration">
      <Field
        type="email"
        label="email"
        autoComplete="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      {/* What the password still needs is a hint while typing, not an error. */}
      <Field
        type="password"
        label="password"
        autoComplete="new-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        hint={password ? describePasswordRequirements(status) : null}
      />
      <AuthErrorMessage message={registrationError} />
      <Button
        onClick={() => handleRegister()}
        text="Register"
        disabled={!email || !password || !isValid}
        loading={registrationPending}
        variant="primary"
        className="AuthForm__submit"
      />
      <TermsAgreement />
    </div>
  );
};

export default RegistrationHandler;
