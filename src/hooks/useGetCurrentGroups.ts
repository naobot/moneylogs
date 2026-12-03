import { collection, where, query, getDocs, limit } from "firebase/firestore";
import { Group } from "@/types/user";
import { absoluteStart, absoluteEnd } from "@/utils/groupBoundaries";
import { useFirebaseCollection } from "./useFirebase";
import { useEffect, useState } from "react";
import { auth, db } from "@/config/firebase-config";
import { useAuthState } from "react-firebase-hooks/auth";
import { storage } from "@/platform";
import { useCurrentUser } from "@/contexts";

export type GroupsResponse = {
  currentGroups: Array<Group>;
  allGroups: Array<Group>;
  isLoading: boolean;
  isSuccess: boolean;
  isError: boolean;
  error?: unknown;
};

// Cache utilities
const USER_DOC_CACHE_DURATION = 24 * 60 * 60 * 1000; // 24 hours for user doc ID mapping

const getCacheKey = (userId: string) => `currentGroups_${userId}`;
const getUserDocCacheKey = (userId: string) => `userDocId_${userId}`;

const setCachedGroups = (userId: string, groups: Group[]) => {
  try {
    const cacheData = {
      data: groups,
      timestamp: Date.now(),
    };
    storage.set(getCacheKey(userId), JSON.stringify(cacheData));
    console.log("💾 Cached current groups");
  } catch (error) {
    console.warn("Failed to cache groups:", error);
  }
};

const getCachedUserDocId = (userId: string): string | null => {
  try {
    const cached = storage.get(getUserDocCacheKey(userId));
    if (!cached) return null;

    const { data, timestamp } = JSON.parse(cached);
    const isExpired = Date.now() - timestamp > USER_DOC_CACHE_DURATION;

    if (isExpired) {
      storage.remove(getUserDocCacheKey(userId));
      return null;
    }

    console.log("📱 Using cached user doc ID");
    return data;
  } catch {
    return null;
  }
};

const setCachedUserDocId = (userId: string, docId: string) => {
  try {
    const cacheData = {
      data: docId,
      timestamp: Date.now(),
    };
    storage.set(getUserDocCacheKey(userId), JSON.stringify(cacheData));
    console.log("💾 Cached user doc ID");
  } catch (error) {
    console.warn("Failed to cache user doc ID:", error);
  }
};

const fetchUserDocIdFromFirestore = async (
  currentUserId: string,
  setUserDocId: (id: string | null) => void,
  setUserIdFetchError: (err: unknown) => void,
) => {
  const cachedDocId = getCachedUserDocId(currentUserId);
  if (cachedDocId) {
    setUserDocId(cachedDocId);
    setUserIdFetchError(null);
    return;
  }

  try {
    const usersQuery = query(
      collection(db, "users"),
      where("userId", "==", currentUserId),
      limit(1),
    );
    console.log("⬇️ executing read on users collection");
    const snapshot = await getDocs(usersQuery);

    if (!snapshot.empty) {
      const docId = snapshot.docs[0].id;
      setUserDocId(docId);
      setUserIdFetchError(null);
      setCachedUserDocId(currentUserId, docId);
    } else {
      setUserDocId(null);
      setUserIdFetchError(new Error("User document not found"));
    }
  } catch (error) {
    setUserDocId(null);
    setUserIdFetchError(error);
  }
};

// By the auth-uid copy of members (functions/src/logMemberUidsPlan.ts): the rules can
// prove this query only reads logs the caller is a member of.
const buildGroupsQuery = (uid: string) =>
  query(collection(db, "log_groups"), where("memberUids", "array-contains", uid));

export const useGetCurrentGroups = (): GroupsResponse => {
  const [userDocId, setUserDocId] = useState<string | null>(null);
  const [userIdFetchError, setUserIdFetchError] = useState<unknown>(null);

  const [firebaseUser, firebaseLoading] = useAuthState(auth);
  const currentUserId = firebaseUser?.uid || null;
  // Looks again once the current user's doc turns up, e.g. after a missing one is made
  // (features/auth/ensureUserDoc.ts), so Home doesn't stay on "couldn't load".
  const knownUserDocId = useCurrentUser().user?.id;

  // Fetch the user's document ID from their userId (with caching)
  useEffect(() => {
    if (!currentUserId) {
      setUserDocId(null);
      return;
    }
    void fetchUserDocIdFromFirestore(currentUserId, setUserDocId, setUserIdFetchError);
  }, [currentUserId, knownUserDocId]);

  const { data, isLoading, isSuccess, isError, error } = useFirebaseCollection<Group>({
    queryBuilder: () => {
      if (!userDocId || !currentUserId) return null;
      console.log("⬇️ executing read on log_groups collection");
      return buildGroupsQuery(currentUserId);
    },
    dataTransformer: (docs) => {
      const groups = docs.map((doc) => ({
        id: doc.id,
        ...doc.data(),
      })) as Group[];

      // Cache the fresh groups data (empty too, so leaving your last log clears it)
      if (currentUserId) {
        setCachedGroups(currentUserId, groups);
      }

      return groups;
    },
    dependencies: [userDocId, currentUserId],
    enabled: !!userDocId && !!currentUserId,
  });

  // Combine loading states and errors
  const combinedIsLoading =
    firebaseLoading || isLoading || (!userDocId && !userIdFetchError && !!currentUserId);
  const combinedIsError = isError || !!userIdFetchError;
  const combinedError = error || userIdFetchError;

  // Use cached data for instant display while fresh data loads
  // Never shown from the cache: it's JSON, so the groups' Timestamps come back as plain
  // { seconds, nanoseconds } objects without toDate(), and everything that reads dates
  // (the nav on every page) crashes.
  const allGroups = isSuccess ? data : [];

  return {
    currentGroups: allGroups.filter((group) => {
      const now = new Date();
      return absoluteStart(group).toDate() <= now && absoluteEnd(group).toDate() >= now;
    }),
    allGroups,
    isLoading: combinedIsLoading,
    isSuccess: !combinedIsLoading && isSuccess && !!userDocId,
    isError: combinedIsError,
    error: combinedError,
  };
};
