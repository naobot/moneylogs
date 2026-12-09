import { createContext, useContext } from "react";
import type { UserData } from "@/hooks/useGetUserInfo";

// The context object alone, without the provider: it imports nothing from Firebase, so
// shared components (the currency pickers) can read the user without loading Firebase
// when imported on their own (visual tests, where there's no config).

export interface CurrentUserContextType {
  user: UserData | undefined;
  /** The user doc exists on the server (see useGetUserInfo). */
  isUserDocSaved: boolean;
  isLoading: boolean;
  isSuccess: boolean;
  isError: boolean;
  error: unknown;
  currentLogId: string | undefined;
}

export const CurrentUserContext = createContext<CurrentUserContextType | undefined>(undefined);

/** The current user, or undefined outside a CurrentUserProvider (shared components in tests). */
export const useMaybeCurrentUser = (): CurrentUserContextType | undefined =>
  useContext(CurrentUserContext);
