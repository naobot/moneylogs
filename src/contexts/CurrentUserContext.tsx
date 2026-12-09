import React, { useContext, useEffect } from "react";
import * as Sentry from "@sentry/react";
import { useAuthState } from "react-firebase-hooks/auth";
import { auth } from "@/config/firebase-config";
import { useGetUserInfo } from "@/hooks/useGetUserInfo";
import { CurrentUserContext, CurrentUserContextType } from "./currentUserContextObject";

export const CurrentUserProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Use Firebase auth as the source of truth
  const [firebaseUser, firebaseLoading] = useAuthState(auth);

  // Sentry events carry the auth uid only (no email or name), so an issue shows how
  // many people it affects.
  const uid = firebaseUser?.uid;
  useEffect(() => {
    Sentry.setUser(uid ? { id: uid } : null);
  }, [uid]);

  // Get user info based on Firebase auth state
  const userInfo = useGetUserInfo(firebaseUser?.uid || "");

  // Combine Firebase loading state with user info loading
  const combinedContextValue = {
    ...userInfo,
    isLoading: firebaseLoading || userInfo.isLoading,
    // If Firebase auth is loading or user is null, treat as no user
    user: firebaseUser ? userInfo.user : undefined,
    isUserDocSaved: !!firebaseUser && userInfo.isUserDocSaved,
  };

  return (
    <CurrentUserContext.Provider value={combinedContextValue}>
      {children}
    </CurrentUserContext.Provider>
  );
};

export const useCurrentUser = (): CurrentUserContextType => {
  const context = useContext(CurrentUserContext);
  if (context === undefined) {
    throw new Error("useCurrentUser must be used within a CurrentUserProvider");
  }
  return context;
};
