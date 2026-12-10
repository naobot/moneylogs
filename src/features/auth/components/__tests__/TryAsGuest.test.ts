import { describe, expect, it } from "vite-plus/test";
import { guestStartFailure } from "../TryAsGuest";

const OFF =
  "Trying without an account isn't available right now. Please create an account instead.";
const RETRY = "Couldn't start that just now. Please try again.";

describe("guestStartFailure", () => {
  it.each(["auth/operation-not-allowed", "auth/admin-restricted-operation"])(
    "treats %s as guest mode being off: no retry, no report",
    (code) => {
      expect(guestStartFailure(code)).toEqual({ report: false, message: OFF });
    },
  );

  it("asks for a retry on rate limiting without reporting it", () => {
    expect(guestStartFailure("auth/too-many-requests")).toEqual({ report: false, message: RETRY });
  });

  it("reports anything else and asks for a retry", () => {
    expect(guestStartFailure("auth/network-request-failed")).toEqual({
      report: true,
      message: RETRY,
    });
    expect(guestStartFailure(undefined)).toEqual({ report: true, message: RETRY });
  });
});
