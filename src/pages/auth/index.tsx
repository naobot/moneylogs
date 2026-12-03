import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useAuthState } from "react-firebase-hooks/auth";
import { auth } from "@/config/firebase-config";
import { LoadingDots } from "@/components/LoadingDots";
import Segmented from "@/components/Segmented";
import SectionLabel from "@/components/SectionLabel";
import TextButton from "@/components/TextButton";
import { isGuest } from "@/features/auth/guest";
import AuthHeader from "@/features/auth/components/AuthHeader";
import SaveGuestAccount from "@/features/auth/components/SaveGuestAccount";
import useSignOut from "@/features/auth/hooks/useSignOut";
import LoginHandler from "@/features/auth/components/LoginHandler";
import RegistrationHandler from "@/features/auth/components/RegistrationHandler";
import ForgotPasswordHandler from "@/features/auth/components/ForgotPasswordHandler";
import TryAsGuest from "@/features/auth/components/TryAsGuest";
import {
  AuthLocationState,
  initialAuthView,
  isInvitePath,
  sanitizeRedirect,
} from "@/features/auth/authRedirect";
import "@/features/auth/LoginPage.scss";

/**
 * /login for someone already trying moneylogs as a guest (e.g. back here through the
 * browser history). Signing in or registering would swap their session and strand what
 * they've logged, so they get the save form instead, and switching accounts goes through
 * sign-out's guest warning.
 */
const GuestOnLogin = () => {
  const { signOut, isPending } = useSignOut();
  return (
    <div className="LoginPage">
      <AuthHeader />
      <p className="LoginPage__note">
        You're trying moneylogs as a guest. Save your account to keep what you've logged and sign in
        from anywhere.
      </p>
      <SaveGuestAccount />
      <div className="LoginPage__links">
        <Link to="/">keep going as a guest</Link>
        <TextButton disabled={isPending} onClick={signOut}>
          sign in to another account
        </TextButton>
      </div>
    </div>
  );
};

export const Auth = () => {
  const [authUser, authLoading] = useAuthState(auth);
  if (authLoading) {
    return (
      <div className="LoginPage" aria-busy="true">
        <LoadingDots />
      </div>
    );
  }
  if (isGuest(authUser)) return <GuestOnLogin />;
  return <AuthForms signedIn={!!authUser} />;
};

type AccountChoice = "register" | "login";

const AuthForms = ({ signedIn }: { signedIn: boolean }) => {
  const location = useLocation();
  const state = location.state as AuthLocationState | null;

  const redirectTo = sanitizeRedirect(state?.from);
  const [currentView, setCurrentView] = useState(initialAuthView(state));
  const [resetEmail, setResetEmail] = useState("");

  return (
    <div className="LoginPage">
      <AuthHeader />
      <Segmented<AccountChoice>
        aria-label="Account"
        className="LoginPage__choice"
        options={[
          { id: "register", label: "I'm a new user" },
          { id: "login", label: "I have an account" },
        ]}
        value={currentView === "register" ? "register" : "login"}
        onChange={setCurrentView}
      />
      {currentView === "login" && (
        <LoginHandler
          redirectTo={redirectTo}
          onForgotPassword={(email) => {
            setResetEmail(email);
            setCurrentView("forgot");
          }}
        />
      )}
      {currentView === "forgot" && (
        <ForgotPasswordHandler initialEmail={resetEmail} onBack={() => setCurrentView("login")} />
      )}
      {currentView === "register" && <RegistrationHandler redirectTo={redirectTo} />}
      {/* Not on the way to an invite (accepting one needs a real account), and not over a
          signed-in account (e.g. back here through the history): it would replace it. */}
      {!signedIn && !isInvitePath(redirectTo) && (
        <section className="LoginPage__guest" aria-labelledby="login-guest">
          <SectionLabel id="login-guest">just looking?</SectionLabel>
          <p>Try it first, and save your account later if you like it.</p>
          <TryAsGuest />
        </section>
      )}
    </div>
  );
};
