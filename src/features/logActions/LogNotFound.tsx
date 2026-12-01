import { Link } from "react-router-dom";
import { useAuthState } from "react-firebase-hooks/auth";
import { auth } from "@/config/firebase-config";
import { useForgetLastPage } from "@/features/startPage/StartPage";

/** Shown for a log link that no longer resolves (deleted, or never existed). */
export const LogNotFound = () => {
  useForgetLastPage(true);
  // Social logs are open to signed-out spectators, whose home is the landing page.
  const [user] = useAuthState(auth);
  return (
    <div className="Content__body">
      <h3>Log not found</h3>
      <p>It may have been deleted by its creator, or the link may be wrong.</p>
      <p>
        <Link to={user ? "/dashboard" : "/"}>Back home</Link>
      </p>
    </div>
  );
};

export default LogNotFound;
