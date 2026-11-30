import { useMemo } from "react";
import { useLocation } from "react-router-dom";

import AuthActionHandler from "@/features/auth/components/AuthActionHandler";
import AuthHeader from "@/features/auth/components/AuthHeader";
import { parseAuthAction } from "@/features/auth/passwordReset";
import "@/features/auth/LoginPage.scss";

/** /auth/action: the custom handler for Firebase's emailed links (reset, verify, recover). */
export const AuthAction = () => {
  const { search } = useLocation();
  const action = useMemo(() => parseAuthAction(search), [search]);

  return (
    <div className="LoginPage AuthAction">
      <AuthHeader />
      <AuthActionHandler action={action} />
    </div>
  );
};

export default AuthAction;
