/**
 * Pure rules for friend codes (friendCodes.ts), free of the SDK for root Vitest. Mirrors
 * src/utils/friendCodes.ts.
 *
 * A friend code is how two people already on moneylogs find each other: eight characters
 * to read out or type, shown as K7QM-3XPD. Typing someone's code shows who it is, and
 * then you can send them a friend request as usual; it never makes you friends by itself
 * (that's the invite link, for people who aren't on the app yet).
 *
 * Codes are Crockford base32: no I, L, O or U, so nothing looks alike. Typing is forgiving:
 * any case, spaces and dashes ignored, and O / I / L read as 0 / 1 / 1. Kept at
 * friend_codes/{CODE} → { userDocId }, written only by the server, without the dash.
 */

import { randomInt } from "node:crypto";

export const FRIEND_CODE_LENGTH = 8;
export const FRIEND_CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

const CODE = new RegExp(`^[${FRIEND_CODE_ALPHABET}]{${FRIEND_CODE_LENGTH}}$`);

/** A new random code (40 bits), undashed. */
export const newFriendCode = (): string =>
  Array.from(
    { length: FRIEND_CODE_LENGTH },
    () => FRIEND_CODE_ALPHABET[randomInt(FRIEND_CODE_ALPHABET.length)],
  ).join("");

/** What someone typed, as a stored code, or null if it can't be one. */
export const normalizeFriendCode = (typed: string): string | null => {
  const code = typed.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  return CODE.test(code) ? code : null;
};

/** `{ code }` for lookupFriendCode, normalized, or null if malformed. */
export const parseFriendCode = (data: unknown): string | null => {
  if (!data || typeof data !== "object") return null;
  const { code } = data as Record<string, unknown>;
  return typeof code === "string" && code.length <= 32 ? normalizeFriendCode(code) : null;
};
