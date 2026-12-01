import { useEffect } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuthState } from "react-firebase-hooks/auth";
import { auth } from "@/config/firebase-config";
import { DASHBOARD_PATH, forgetLastPage, rememberLastPage, startPage } from "@/utils/lastPage";

/**
 * `/` for a signed-in user: reopen the page they were last on (the dashboard or a log).
 * A query or hash on `/` was meant for the dashboard (older gift links and emails use
 * `/?unwrap=…#knickknacks`), so those go there with it. Render behind CheckAuth.
 */
export const StartPageRedirect = () => {
  const { search, hash } = useLocation();
  const to =
    search || hash ? `${DASHBOARD_PATH}${search}${hash}` : startPage(auth.currentUser?.uid);
  return <Navigate to={to} replace />;
};

/** Renders nothing; remembers each dashboard or log page a signed-in user opens. */
export const LastPageTracker = () => {
  const { pathname } = useLocation();
  const [user] = useAuthState(auth);
  const uid = user?.uid;
  useEffect(() => {
    if (uid) rememberLastPage(uid, pathname);
  }, [uid, pathname]);
  return null;
};

/** For a log page that turned out missing or private: don't reopen it on the next start. */
export const useForgetLastPage = (forget: boolean) => {
  const { pathname } = useLocation();
  const [user] = useAuthState(auth);
  const uid = user?.uid;
  useEffect(() => {
    if (forget && uid) forgetLastPage(uid, pathname);
  }, [forget, uid, pathname]);
};
