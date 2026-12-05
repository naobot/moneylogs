import { describe, expect, it } from "vite-plus/test";
import { shouldShowFirstPostTips } from "../firstPostTips";

describe("shouldShowFirstPostTips", () => {
  it("shows to a loaded user who hasn't had the tips", () => {
    expect(shouldShowFirstPostTips({ user: {}, legacyDone: false })).toBe(true);
    expect(shouldShowFirstPostTips({ user: { tutorials: {} }, legacyDone: false })).toBe(true);
  });

  it("never shows while the user is still loading", () => {
    expect(shouldShowFirstPostTips({ user: undefined, legacyDone: false })).toBe(false);
  });

  it("stays hidden once recorded on the user doc, on any device", () => {
    expect(
      shouldShowFirstPostTips({
        user: { tutorials: { firstPost: { seconds: 1 } } },
        legacyDone: false,
      }),
    ).toBe(false);
  });

  it("honours the old device flag", () => {
    expect(shouldShowFirstPostTips({ user: {}, legacyDone: true })).toBe(false);
  });

  it("waits until the welcome wizard is done", () => {
    expect(shouldShowFirstPostTips({ user: { onboardingPending: true }, legacyDone: false })).toBe(
      false,
    );
  });
});
