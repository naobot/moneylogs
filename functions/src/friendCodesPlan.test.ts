import { describe, it, expect } from "vite-plus/test";
import {
  FRIEND_CODE_ALPHABET,
  FRIEND_CODE_LENGTH,
  newFriendCode,
  normalizeFriendCode,
  parseFriendCode,
} from "./friendCodesPlan";

describe("newFriendCode", () => {
  it("makes codes from the alphabet that normalize to themselves", () => {
    for (let i = 0; i < 100; i++) {
      const code = newFriendCode();
      expect(code).toHaveLength(FRIEND_CODE_LENGTH);
      expect(code.split("").every((c) => FRIEND_CODE_ALPHABET.includes(c))).toBe(true);
      expect(normalizeFriendCode(code)).toBe(code);
    }
  });

  it("doesn't repeat", () => {
    expect(new Set(Array.from({ length: 200 }, newFriendCode)).size).toBe(200);
  });

  it("has no look-alike letters", () => {
    expect(FRIEND_CODE_ALPHABET).not.toMatch(/[ILOU]/);
    expect(FRIEND_CODE_ALPHABET).toHaveLength(32);
  });
});

describe("normalizeFriendCode", () => {
  it.each([
    ["K7QM-3XPD", "K7QM3XPD"],
    ["k7qm3xpd", "K7QM3XPD"],
    [" k7qm 3xpd ", "K7QM3XPD"],
    ["A11C-E000", "A11CE000"],
    // Look-alikes read as the digits they're mistaken for.
    ["aIlc-eOoo", "A11CE000"],
  ])("reads %j as %s", (typed, code) => {
    expect(normalizeFriendCode(typed)).toBe(code);
  });

  it.each(["", "K7QM-3XP", "K7QM-3XPDD", "K7QM-3XP!", "UUUU-UUUU", "K7QM_3XPD"])(
    "rejects %j",
    (typed) => {
      expect(normalizeFriendCode(typed)).toBeNull();
    },
  );
});

describe("parseFriendCode", () => {
  it("normalizes { code }", () => {
    expect(parseFriendCode({ code: "k7qm-3xpd" })).toBe("K7QM3XPD");
  });

  it.each([null, undefined, "K7QM3XPD", {}, { code: 12345678 }, { code: "x".repeat(40) }])(
    "rejects %j",
    (data) => {
      expect(parseFriendCode(data)).toBeNull();
    },
  );
});
