import { describe, it, expect } from "vite-plus/test";
import {
  JoinFacts,
  joinPreview,
  joinState,
  parseCodeRequest,
  parseLogInviteRequest,
} from "./logInviteLinksPlan";

const facts = (overrides: Partial<JoinFacts> = {}): JoinFacts => ({
  exists: true,
  isMember: false,
  codeMatches: true,
  invitedInApp: false,
  ended: false,
  memberCount: 2,
  maxParticipants: 5,
  ...overrides,
});

describe("parseLogInviteRequest", () => {
  it("reads a log id and code", () => {
    expect(parseLogInviteRequest({ logId: "g1", code: "abcDEF12_-" })).toEqual({
      logId: "g1",
      code: "abcDEF12_-",
    });
  });

  it("treats a malformed code as none", () => {
    expect(parseLogInviteRequest({ logId: "g1", code: "short" })).toEqual({ logId: "g1" });
    expect(parseLogInviteRequest({ logId: "g1" })).toEqual({ logId: "g1" });
  });

  it("refuses a bad log id", () => {
    expect(parseLogInviteRequest({ logId: "a/b" })).toBeNull();
    expect(parseLogInviteRequest(null)).toBeNull();
  });
});

describe("parseCodeRequest", () => {
  it("reads reset only when it's true", () => {
    expect(parseCodeRequest({ logId: "g1", reset: true })).toEqual({ logId: "g1", reset: true });
    expect(parseCodeRequest({ logId: "g1", reset: "yes" })).toEqual({ logId: "g1", reset: false });
    expect(parseCodeRequest({})).toBeNull();
  });
});

describe("joinState", () => {
  it("lets someone with the current code join a log with room", () => {
    expect(joinState(facts())).toBe("open");
  });

  it("lets a friend invited in the app join without a code", () => {
    expect(joinState(facts({ codeMatches: false, invitedInApp: true }))).toBe("open");
  });

  it("turns away an old or missing code with no invite in the inbox", () => {
    expect(joinState(facts({ codeMatches: false }))).toBe("invalid");
  });

  it("takes members straight in, whatever the link", () => {
    expect(joinState(facts({ isMember: true, codeMatches: false, ended: true }))).toBe("member");
  });

  it("says when the log has ended or is full", () => {
    expect(joinState(facts({ ended: true }))).toBe("ended");
    expect(joinState(facts({ memberCount: 5 }))).toBe("full");
  });

  it("treats a missing or deleting log as a bad link", () => {
    expect(joinState(facts({ exists: false }))).toBe("invalid");
  });
});

describe("joinPreview", () => {
  it("names the log and its room for someone invited", () => {
    expect(joinPreview(facts(), "Tokyo")).toEqual({
      state: "open",
      title: "Tokyo",
      memberCount: 2,
      spotsLeft: 3,
    });
  });

  it("tells someone uninvited nothing about the log", () => {
    expect(joinPreview(facts({ codeMatches: false }), "Tokyo")).toEqual({ state: "invalid" });
  });
});
