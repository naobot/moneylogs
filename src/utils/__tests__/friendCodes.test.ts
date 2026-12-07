import { describe, it, expect } from "vite-plus/test";
import {
  FRIEND_CODE_ALPHABET,
  FRIEND_CODE_LENGTH,
  formatFriendCode,
  normalizeFriendCode,
} from "../friendCodes";
import * as server from "../../../functions/src/friendCodesPlan";

describe("friend codes", () => {
  it("match the server's rules", () => {
    expect(FRIEND_CODE_ALPHABET).toBe(server.FRIEND_CODE_ALPHABET);
    expect(FRIEND_CODE_LENGTH).toBe(server.FRIEND_CODE_LENGTH);
    for (const typed of ["k7qm-3xpd", "aIlc-eOoo", "K7QM3XP", "UUUU-UUUU", " er1k 0000 "]) {
      expect(normalizeFriendCode(typed)).toBe(server.normalizeFriendCode(typed));
    }
  });

  it("round-trips through the dashed form", () => {
    const code = server.newFriendCode();
    expect(formatFriendCode(code)).toMatch(/^.{4}-.{4}$/);
    expect(normalizeFriendCode(formatFriendCode(code))).toBe(code);
  });

  it("leaves anything else as it is", () => {
    expect(formatFriendCode("ABC")).toBe("ABC");
  });
});
