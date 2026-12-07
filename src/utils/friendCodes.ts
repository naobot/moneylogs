/**
 * Friend codes: eight characters someone already on moneylogs can read out or type, shown
 * as K7QM-3XPD. Typing one finds that person so you can send them a friend request; it
 * never makes you friends by itself (that's the invite link). Mirrors
 * functions/src/friendCodesPlan.ts; a root test keeps the two in step.
 *
 * Crockford base32: no I, L, O or U. Typing is forgiving: any case, spaces and dashes
 * ignored, O / I / L read as 0 / 1 / 1.
 */

export const FRIEND_CODE_LENGTH = 8;
export const FRIEND_CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

const CODE = new RegExp(`^[${FRIEND_CODE_ALPHABET}]{${FRIEND_CODE_LENGTH}}$`);

/** What someone typed, as a stored code, or null if it can't be one. */
export const normalizeFriendCode = (typed: string): string | null => {
  const code = typed.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  return CODE.test(code) ? code : null;
};

/** A stored code as people see it: K7QM-3XPD. */
export const formatFriendCode = (code: string): string =>
  code.length === FRIEND_CODE_LENGTH ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
