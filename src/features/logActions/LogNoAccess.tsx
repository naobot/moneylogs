import { Link, useLocation } from "react-router-dom";
import { useAuthState } from "react-firebase-hooks/auth";
import { auth } from "@/config/firebase-config";
import { isGuest } from "@/features/auth/guest";
import { AuthLocationState } from "@/features/auth/authRedirect";
import { useForgetLastPage } from "@/features/startPage/StartPage";
import { noAccessReason } from "@/utils/logVisibility";
import Button from "@/components/Button";

/**
 * Shown for a log whose creator limited who can see it (utils/logVisibility), to someone
 * outside that. A refused reader can't read the setting itself, so the message goes by
 * who they are: without an account, signing in might be all it takes.
 */
export const LogNoAccess = () => {
  useForgetLastPage(true);
  const { pathname, search, hash } = useLocation();
  const [user] = useAuthState(auth);
  const guest = isGuest(user);
  const reason = noAccessReason({ hasAccount: !!user && !guest });
  const login: AuthLocationState = { view: "login", from: pathname + search + hash };

  return (
    <div className="Content__body LogNoAccess">
      <h3>This log is private</h3>
      {reason === "members_only" ? (
        <>
          <p>Only its members can see it.</p>
          <p>If you'd like to join, ask a member for an invite link.</p>
        </>
      ) : guest ? (
        <p>
          Its creator has kept it to people with an account. Save your account, then open the link
          again.
        </p>
      ) : (
        <>
          <p>Its creator has kept it to people signed in to moneylogs, or to its members.</p>
          <Button to="/login" state={login} text="Sign in to see it" />
        </>
      )}
      <p>
        <Link to={user ? "/dashboard" : "/"}>Back home</Link>
      </p>
    </div>
  );
};

export default LogNoAccess;
