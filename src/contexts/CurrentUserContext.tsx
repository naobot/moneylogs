import React, { createContext, useContext, useEffect } from "react";
import * as Sentry from "@sentry/react";
import { useAuthState } from "react-firebase-hooks/auth";
import { auth } from "@/config/firebase-config";
import { useGetUserInfo, UserData } from "@/hooks/useGetUserInfo";

interface CurrentUserContextType {
  user: UserData | undefined;
  /** The user doc exists on the server (see useGetUserInfo). */
  isUserDocSaved: boolean;
  isLoading: boolean;
  isSuccess: boolean;
  isError: boolean;
  error: unknown;
  currentLogId: string | undefined;
}

const CurrentUserContext = createContext<CurrentUserContextType | undefined>(undefined);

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

/** The current user, or undefined outside a CurrentUserProvider (shared components in tests). */
export const useMaybeCurrentUser = (): CurrentUserContextType | undefined =>
  useContext(CurrentUserContext);

export const useCurrentUser = (): CurrentUserContextType => {
  const context = useContext(CurrentUserContext);
  if (context === undefined) {
    throw new Error("useCurrentUser must be used within a CurrentUserProvider");
  }
  return context;
};
