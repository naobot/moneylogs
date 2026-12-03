import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { signInWithEmailAndPassword } from "firebase/auth";
import { auth } from "@/config/firebase-config";

import Field from "@/components/Field";
import "@/features/auth/AuthForm.scss";
import Button from "@/components/Button";
import TextButton from "@/components/TextButton";
import AuthErrorMessage from "@/features/auth/components/AuthErrorMessage";
import { getLoginErrorMessage } from "@/features/auth/loginErrors";
import { track } from "@/utils/analytics";

type LoginHandlerProps = {
  redirectTo?: string;
  /** Opens the forgot-password view, carrying over whatever email was typed. */
  onForgotPassword?: (email: string) => void;
};

const LoginHandler = ({ redirectTo, onForgotPassword }: LoginHandlerProps) => {
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loginPending, setLoginPending] = useState(false);
  const [loginError, setLoginError] = useState("");

  const handleLogin = () => {
    setLoginPending(true);
    setLoginError("");
    signInWithEmailAndPassword(auth, email, password)
      .then(() => {
        track("login", { method: "email" });
        setLoginPending(false);
        void navigate(redirectTo ?? "/");
      })
      .catch((error) => {
        const errorCode = error.code;
        const errorMessage = error.message;
        setLoginPending(false);
        setLoginError(getLoginErrorMessage(errorCode));
        console.log(`${errorCode}: ${errorMessage}`);
      });
  };

  return (
    <div className="AuthForm Login">
      <Field
        type="email"
        label="email"
        autoComplete="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      <Field
        type="password"
        label="password"
        autoComplete="current-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      <AuthErrorMessage message={loginError} />
      <Button
        onClick={() => handleLogin()}
        text="Sign in"
        loading={loginPending}
        disabled={!email || !password}
        variant="primary"
        className="AuthForm__submit"
      />
      {onForgotPassword && (
        <TextButton onClick={() => onForgotPassword(email.trim())} className="AuthForm__aside">
          forgot password
        </TextButton>
      )}
    </div>
  );
};

export default LoginHandler;
