import { httpsCallable } from "firebase/functions";
import { functions } from "@/config/firebase-config";

/**
 * Friend codes (functions/src/friendCodes.ts, src/utils/friendCodes.ts). Each person has
 * one at a time; resetting it retires the old one. Looking one up only says whose it is:
 * the request is the ordinary requestFriend.
 */

export type FriendCodeLookup = { userDocId: string; self: boolean };

const getFriendCodeCallable = httpsCallable<{ reset?: boolean }, { code: string }>(
  functions,
  "getFriendCode",
);
const lookupFriendCodeCallable = httpsCallable<{ code: string }, FriendCodeLookup>(
  functions,
  "lookupFriendCode",
);

export const getFriendCode = async (reset = false) =>
  (await getFriendCodeCallable(reset ? { reset } : {})).data.code;

export const lookupFriendCode = async (code: string) =>
  (await lookupFriendCodeCallable({ code })).data;

/** The code isn't anyone's (unknown, reset, or blocked either way: the server won't say). */
export const isFriendCodeNotFound = (error: unknown): boolean => {
  const code = (error as { code?: unknown } | null)?.code;
  return code === "functions/not-found" || code === "functions/invalid-argument";
};
