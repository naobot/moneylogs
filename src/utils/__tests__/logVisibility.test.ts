import { describe, it, expect } from "vite-plus/test";
import { LOG_VISIBILITIES, logVisibility, noAccessReason, VISIBILITY_COPY } from "../logVisibility";

describe("logVisibility", () => {
  it("reads each setting", () => {
    for (const v of LOG_VISIBILITIES) expect(logVisibility({ visibility: v })).toBe(v);
  });

  it("treats logs from before the setting as open to anyone with the link", () => {
    expect(logVisibility({})).toBe("link");
    expect(logVisibility(undefined)).toBe("link");
  });

  it("treats anything unknown as the default", () => {
    expect(logVisibility({ visibility: "public" })).toBe("link");
    expect(logVisibility({ visibility: 3 })).toBe("link");
  });

  it("has words for every setting", () => {
    for (const v of LOG_VISIBILITIES) expect(VISIBILITY_COPY[v].label).toBeTruthy();
  });
});

describe("noAccessReason", () => {
  it("asks people without an account (signed out or guests) to sign in", () => {
    expect(noAccessReason({ hasAccount: false })).toBe("sign_in");
  });

  it("tells account holders the log is for members", () => {
    expect(noAccessReason({ hasAccount: true })).toBe("members_only");
  });
});
