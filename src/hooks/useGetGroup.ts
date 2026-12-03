import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { FirebaseError } from "firebase/app";
import { useAuthState } from "react-firebase-hooks/auth";
import { Group } from "@/types/user";
import { auth, db } from "@/config/firebase-config";

/** The rules turned the reader away (the log's visibility), as opposed to no such log. */
export const isPermissionDenied = (err: unknown): boolean =>
  err instanceof FirebaseError && err.code === "permission-denied";

export const useGetGroup = (groupId?: string) => {
  // Who can read a log depends on who's asking (log_groups.visibility), so wait for
  // sign-in to settle and listen again as someone else when it changes.
  const [authUser, authLoading] = useAuthState(auth);
  const uid = authUser?.uid ?? null;

  const [state, setState] = useState({
    group: undefined as Group | undefined,
    // Loading from the first render, so "not loaded" never reads as "no such log".
    isLoading: !!groupId,
    isSuccess: false,
    isError: false,
    /** The log exists but this reader may not see it (see utils/logVisibility). */
    isDenied: false,
    error: undefined as unknown,
  });

  useEffect(() => {
    if (!groupId || authLoading) return;

    setState((prev) => ({ ...prev, isLoading: true }));

    // Listen live so membership changes (and a stale initial read on refresh)
    // surface without a remount — the same reason useGetGroupUsers subscribes.
    console.log("🔄 setting up real-time listener on log_groups collection");
    const unsubscribe = onSnapshot(
      doc(db, "log_groups", groupId),
      (docSnap) => {
        if (docSnap.exists()) {
          setState({
            group: { id: groupId, ...docSnap.data() } as Group,
            isLoading: false,
            isSuccess: true,
            isError: false,
            isDenied: false,
            error: undefined,
          });
        } else {
          setState({
            group: undefined,
            isLoading: false,
            isSuccess: false,
            isError: true,
            isDenied: false,
            error: new Error("Group does not exist"),
          });
        }
      },
      (err) => {
        setState({
          group: undefined,
          isLoading: false,
          isSuccess: false,
          isError: true,
          isDenied: isPermissionDenied(err),
          error: err,
        });
      },
    );

    return () => {
      console.log("🔌 cleaning up log_groups real-time listener");
      unsubscribe();
    };
  }, [groupId, authLoading, uid]);

  return {
    // Retained for API compatibility; the live listener keeps data current, so a
    // manual refetch is no longer needed.
    refetch: () => {},
    ...state,
  };
};
