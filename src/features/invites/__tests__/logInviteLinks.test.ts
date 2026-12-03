import { describe, it, expect, vi } from "vite-plus/test";

vi.mock("@/config/firebase-config", () => ({ functions: {} }));
vi.mock("firebase/functions", () => ({ httpsCallable: () => async () => ({ data: {} }) }));

import { joinRefusal, logJoinPath } from "../logInviteLinks";

describe("logJoinPath", () => {
  it("puts the code after the log", () => {
    expect(logJoinPath("g1", "abcdefghij")).toBe("/g/g1/join/abcdefghij");
  });
});

describe("joinRefusal", () => {
  it("reads a full or ended log from the error's details", () => {
    expect(
      joinRefusal({ code: "functions/failed-precondition", details: { reason: "full" } }),
    ).toBe("full");
    expect(
      joinRefusal({ code: "functions/failed-precondition", details: { reason: "ended" } }),
    ).toBe("ended");
  });

  it("treats not-found as a bad link", () => {
    expect(joinRefusal({ code: "functions/not-found" })).toBe("invalid");
  });

  it("leaves anything else as worth retrying", () => {
    expect(joinRefusal({ code: "functions/unavailable" })).toBeNull();
    expect(joinRefusal(new Error("x"))).toBeNull();
  });
});
