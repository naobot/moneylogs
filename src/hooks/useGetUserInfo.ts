import type { LogTrackingMap } from "@/utils/trackedLogs";
import { useState, useEffect, useRef } from "react";
import {
  collection,
  where,
  query,
  onSnapshot,
  Timestamp,
  waitForPendingWrites,
} from "firebase/firestore";
import { auth, db } from "@/config/firebase-config";
import { ensureUserDoc, missingUserDocDelay } from "@/features/auth/ensureUserDoc";
import { ArchivedLogsMap } from "@/utils/archivedLogs";
import type { EmailPrefs, NotificationPrefs } from "@/types/notification";
import { LogLastViewedAtMap } from "@/utils/logActivity";
import type { Currency } from "@/types/user";
import { reportError } from "@/utils/reportError";
import { storage } from "@/platform";

export type MoneyLog = {
  id: number;
};

export type YearReviewSeen = Record<
  string,
  | {
      openedAt?: { seconds: number };
      promptedAt?: { seconds: number };
      /** When a count first found enough of the year logged (useReviewEligible). */
      eligibleAt?: { seconds: number };
    }
  | undefined
>;

export type UserTutorials = {
  /** Per financial log: when its tooltip tour was finished or skipped. */
  ledgerTours?: Record<string, Timestamp>;
  /** Legacy: the one personal-log tour before it went per-log. No longer read. */
  ledgerTour?: Timestamp;
  /** When the Home nudge pointing at the personal ledger was dismissed or followed. */
  ledgerNudge?: Timestamp;
  /** When the "what's a sublog?" slides were first closed (read or skipped). */
  sublogIntro?: Timestamp;
  /** When the social-log "first post" tips were shown (or the first post saved). */
  firstPost?: Timestamp;
  /**
   * When the one-time "new: category emoji" pop-up opened. Set at sign-up for accounts
   * made since (their logs start with emoji), so they never see it.
   */
  categoryEmojiIntro?: Timestamp;
  /**
   * When the one-time "every currency" pop-up opened (#267). Set at sign-up for accounts
   * made since (the welcome wizard asks for their currencies), so they never see it.
   */
  currenciesIntro?: Timestamp;
  /**
   * When the "split costs" slides first opened (by themselves on Home, or from Manage).
   * Set at sign-up for accounts made since, so Home never announces it to them.
   */
  splitIntro?: Timestamp;
  /**
   * When the "one-offs" slides first opened (by themselves on Home). Set at sign-up for
   * accounts made since, so Home never announces it to them.
   */
  oneOffIntro?: Timestamp;
  /**
   * When the "goals" slides (goals and goal circles) first opened, by themselves on Home.
   * Set at sign-up for accounts made since, so Home never announces it to them.
   */
  goalsIntro?: Timestamp;
};

export type UserData = {
  id: string;
  createdAt: {
    seconds: number;
    nanoseconds: number;
  };
  displayName: string;
  displayLocation?: string;
  email: string;
  groups: Array<string>;
  userId: string;
  currentLogId: string;
  timezone?: string;
  /** The place picked for the timezone ("Kyoto, Japan"). Private: not mirrored to profiles. */
  timezonePlace?: string;
  /** The picked city's position, rounded to 0.1°, for the buddy's weather. Private. */
  placeCoords?: { lat: number; lon: number };
  /** The picked city's ISO country code, for the buddy's holidays. Private. */
  placeCountry?: string;
  /** "label|timezone" the coordinates were saved for (placeKeyOf); unused once it differs. */
  placeKey?: string;
  /** The buddy talks about weather and holidays where they live (absent = on). */
  buddyLocal?: boolean;
  pinnedPosts?: {
    [logGroupId: string]: {
      [pinnedPost: string]: string;
    };
  };
  commentSubscriptions?: {
    [logPostId: string]: {
      [lastViewedAt: string]: Timestamp;
    };
  };
  hasUnreadComments?: {
    [groupId: string]: boolean;
  };
  viewTracking?: {
    [key: string]: {
      [key: string]: {
        lastViewedAt: Timestamp;
      };
    };
  } /** Logs this user has archived for themselves (see utils/archivedLogs). */;
  archivedLogs?: ArchivedLogsMap;
  /** This user's tracked / untracked choices for their financial logs (see utils/trackedLogs). */
  logTracking?: LogTrackingMap;
  /** When this user last opened each log (see utils/logActivity). */
  logLastViewedAt?: LogLastViewedAtMap;
  /** Per-type notification switches; unset keys use the defaults in utils/notificationTypes. */
  notificationPrefs?: NotificationPrefs;
  /** Per-type daily email digest switches; unset keys use EMAIL_PREF_DEFAULTS. */
  emailPrefs?: EmailPrefs;
  /** Switches all email off (the "unsubscribe from all" link sets it too). */
  emailPaused?: boolean;
  /** The evening push when they haven't checked in all day; unset is on (functions/src/eveningReminder.ts). */
  checkInReminder?: boolean;
  /** Show my friends list on my profile (opt-in; see functions/src/friendList.ts). */
  showFriends?: boolean;
  /** Leave me off other people's public friends lists (opt-out). */
  hideFromFriendLists?: boolean;
  /** Id of the solo "personal" ledger made for this user (see utils/personalLedger). */
  personalLedgerId?: string;
  /** The currency the user chose as theirs (see utils/currency for how it's applied). */
  defaultCurrency?: Currency;
  /**
   * Every currency they use, in their order (pickers offer these; see
   * utils/currencySearch). Unset until they first add one: the common ones stand in.
   */
  currencies?: Currency[];
  /** Set at registration until the welcome wizard is finished (see features/onboarding). */
  onboardingPending?: boolean;
  /** One-time guided tours and nudges this user has already seen. */
  tutorials?: UserTutorials;
  /** The year in review, per year ("2026"): when it was first opened, when the pop-up was answered. */
  yearReview?: YearReviewSeen;
  /** Self-drawn 30×30 pixel avatar ("#"/"." rows), mirrored to profiles/{id}. */
  avatar?: string[] | null;
  /**
   * Every knick-knack item this user has ever kept, given away or not (server-written by
   * functions/src/mirrorShelf.ts). Private: the drawer's collection view only.
   */
  knickKnacksKept?: string[];
};

export interface CacheableUserData {
  id: string;
  createdAt: {
    seconds: number;
    nanoseconds: number;
  };
  displayName: string;
  displayLocation?: string;
  email: string;
  userId: string;
  currentLogId: string;
  timezone?: string;
  /** The place picked for the timezone ("Kyoto, Japan"). Private: not mirrored to profiles. */
  timezonePlace?: string;
  pinnedPosts?: {
    [logGroupId: string]: {
      [pinnedPost: string]: string;
    };
  };
  archivedLogs?: ArchivedLogsMap;
  logTracking?: LogTrackingMap;
  logLastViewedAt?: LogLastViewedAtMap;
  personalLedgerId?: string;
  defaultCurrency?: Currency;
  currencies?: Currency[];
  onboardingPending?: boolean;
  tutorials?: UserTutorials;
  yearReview?: YearReviewSeen;
  avatar?: string[] | null;
}

const CACHE_DURATION = 60 * 60 * 1000;
const getCacheKey = (userId: string) => `currentUser_${userId}`;

export const getCachedUser = (userId: string): CacheableUserData | null => {
  try {
    const cached = storage.get(getCacheKey(userId));
    if (!cached) return null;

    const { data, timestamp } = JSON.parse(cached) as {
      data: CacheableUserData;
      timestamp: number;
    };
    const isExpired = Date.now() - timestamp > CACHE_DURATION;

    if (isExpired) {
      storage.remove(getCacheKey(userId));
      return null;
    }

    console.log("📱 Using cached current user profile");
    return data;
  } catch {
    return null;
  }
};

export const setCachedUser = (userId: string, user: CacheableUserData) => {
  try {
    const cacheData = {
      data: user,
      timestamp: Date.now(),
    };
    storage.set(getCacheKey(userId), JSON.stringify(cacheData));
    console.log("💾 Cached current user profile");
  } catch (error) {
    console.warn("Failed to cache user:", error);
  }
};

export const useGetUserInfo = (userId: string) => {
  const [user, setUser] = useState<UserData | undefined>(undefined);
  // The userId the current answer (cache, snapshot or error) is for. Loading is derived
  // from it, so a new userId reads as loading from its first render, not "no user".
  const [resolvedFor, setResolvedFor] = useState<string | null>(null);
  const isLoading = !!userId && resolvedFor !== userId;
  const [error, setError] = useState<unknown>(null);
  // The user doc id the server has confirmed. See isUserDocSaved below.
  const [savedDocId, setSavedDocId] = useState<string | null>(null);
  const unsubscribeRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!userId) {
      setUser(undefined);
      return;
    }

    const cachedUser = getCachedUser(userId);
    // Never carry a previous account's user over to this one.
    setUser(cachedUser ? (cachedUser as unknown as UserData) : undefined);
    if (cachedUser) setResolvedFor(userId);

    let healTimer: ReturnType<typeof setTimeout> | undefined;
    let healAsked = false;
    const healMissingUserDoc = (uid: string) => {
      const authUser = auth.currentUser;
      if (healAsked || healTimer || authUser?.uid !== uid) return;
      healTimer = setTimeout(
        () => {
          healTimer = undefined;
          healAsked = true;
          ensureUserDoc().catch((err) =>
            reportError(err, { feature: "account", action: "ensure_user_doc" }),
          );
        },
        missingUserDocDelay(authUser.metadata.creationTime, Date.now()),
      );
    };

    console.log("🔄 setting up real-time listener for current user");

    const userQuery = query(collection(db, "users"), where("userId", "==", userId));

    const unsubscribe = onSnapshot(
      userQuery,
      (snapshot) => {
        if (!snapshot.empty) {
          clearTimeout(healTimer);
          healTimer = undefined;
          const userDoc = snapshot.docs[0];
          const userData = {
            id: userDoc.id,
            ...userDoc.data(),
          } as UserData;

          console.log("📡 received current user data from real-time listener");

          setUser(userData);
          setResolvedFor(userId);
          setError(null);

          // Registration's addDoc shows up here before the server has it. Wait for it
          // to land; once a doc is saved it stays saved, whatever later edits are pending.
          if (!userDoc.metadata.hasPendingWrites) {
            setSavedDocId(userDoc.id);
          } else {
            waitForPendingWrites(db).then(
              () => setSavedDocId(userDoc.id),
              () => {
                // Signed out or the app closed first; the next snapshot tries again.
              },
            );
          }

          const cacheableData: CacheableUserData = {
            id: userData.id,
            createdAt: userData.createdAt,
            displayName: userData.displayName,
            displayLocation: userData.displayLocation,
            email: userData.email,
            userId: userData.userId,
            currentLogId: userData.currentLogId,
            timezone: userData.timezone,
            timezonePlace: userData.timezonePlace,
            pinnedPosts: userData.pinnedPosts,
            archivedLogs: userData.archivedLogs,
            // So Home can count new activity before the live listener lands.
            logLastViewedAt: userData.logLastViewedAt,
            personalLedgerId: userData.personalLedgerId,
            // So the welcome gate and the currency prompt don't misfire before the listener lands.
            defaultCurrency: userData.defaultCurrency,
            // So pickers offer your own currencies before the listener lands.
            currencies: userData.currencies,
            onboardingPending: userData.onboardingPending,
            tutorials: userData.tutorials,
            // So the year-in-review pop-up doesn't flash before the listener lands.
            yearReview: userData.yearReview,
            avatar: userData.avatar,
          };

          setCachedUser(userId, cacheableData);
        } else {
          setUser(undefined);
          setResolvedFor(userId);
          setError(new Error("User not found"));
          // Signed in, and the server says there's no user doc: registration was cut off
          // between making the account and the doc. Make it now; this listener picks it up.
          if (!snapshot.metadata.fromCache) healMissingUserDoc(userId);
        }
      },
      (err) => {
        setError(err);
        setResolvedFor(userId);
        reportError(err, { feature: "account", action: "listen_current_user" });
      },
    );

    unsubscribeRef.current = unsubscribe;

    return () => {
      clearTimeout(healTimer);
      if (unsubscribeRef.current) {
        console.log("🔌 cleaning up current user real-time listener");
        unsubscribeRef.current();
        unsubscribeRef.current = null;
      }
    };
  }, [userId]);

  return {
    user,
    /**
     * Whether the user doc exists on the server, not just in this tab's pending writes.
     * Rules that check ownership read it there (ownsUserDoc), so queries of the user's
     * subcollections must wait for this, or a brand-new account's first query is denied.
     */
    isUserDocSaved: !!user && savedDocId === user.id,
    isLoading,
    isSuccess: !!user && !error,
    isError: !!error,
    error,
    currentLogId: user?.currentLogId,
  };
};
