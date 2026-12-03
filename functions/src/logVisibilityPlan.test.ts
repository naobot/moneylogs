import { describe, it, expect } from "vite-plus/test";
import { canViewLogAs, visibilityNarrowed } from "./logVisibilityPlan";

const member = { uid: "m1", anonymous: false };
const account = { uid: "a1", anonymous: false };
const guest = { uid: "g1", anonymous: true };

describe("canViewLogAs", () => {
  it("matches canViewLog in the rules for every setting and reader", () => {
    const cases: Array<[unknown, typeof member | null, boolean]> = [
      [undefined, null, true],
      ["link", guest, true],
      ["signed_in", null, false],
      ["signed_in", guest, false],
      ["signed_in", account, true],
      ["members", account, false],
      ["members", member, true],
      ["bogus", null, true],
    ];
    for (const [visibility, viewer, expected] of cases) {
      expect(canViewLogAs({ visibility, memberUids: ["m1"] }, viewer)).toBe(expected);
    }
  });

  it("lets nobody but members into a members-only log without memberUids", () => {
    expect(canViewLogAs({ visibility: "members" }, member)).toBe(false);
  });
});

describe("visibilityNarrowed", () => {
  it("is true only when the log becomes more private", () => {
    expect(visibilityNarrowed(undefined, "signed_in")).toBe(true);
    expect(visibilityNarrowed("link", "members")).toBe(true);
    expect(visibilityNarrowed("signed_in", "members")).toBe(true);
    expect(visibilityNarrowed("members", "link")).toBe(false);
    expect(visibilityNarrowed("members", "members")).toBe(false);
    expect(visibilityNarrowed("link", undefined)).toBe(false);
  });
});
