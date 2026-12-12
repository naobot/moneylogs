import { describe, it, expect } from "vite-plus/test";

import { isPreviewBuild, shouldShowSplitIntro } from "../splitIntroRules";

describe("isPreviewBuild", () => {
  it("is only the PR preview build", () => {
    expect(isPreviewBuild("preview")).toBe(true);
    expect(isPreviewBuild("production")).toBe(false);
    expect(isPreviewBuild("development")).toBe(false);
    expect(isPreviewBuild(undefined)).toBe(false);
  });
});

describe("shouldShowSplitIntro", () => {
  const unseen = { tutorials: {} };
  const seen = { tutorials: { splitIntro: { seconds: 1 } } };

  it("opens once on Home for an account that hasn't seen it", () => {
    expect(shouldShowSplitIntro(unseen, "/dashboard", false)).toBe(true);
    expect(shouldShowSplitIntro(seen, "/dashboard", false)).toBe(false);
  });

  it("only on Home, after the welcome wizard, signed in", () => {
    expect(shouldShowSplitIntro(unseen, "/l/abc", false)).toBe(false);
    expect(shouldShowSplitIntro({ ...unseen, onboardingPending: true }, "/dashboard", false)).toBe(
      false,
    );
    expect(shouldShowSplitIntro(null, "/dashboard", false)).toBe(false);
  });

  it("ignores the seen-flag on a preview build, but still only on Home after the wizard", () => {
    expect(shouldShowSplitIntro(seen, "/dashboard", true)).toBe(true);
    expect(shouldShowSplitIntro(seen, "/l/abc", true)).toBe(false);
    expect(shouldShowSplitIntro({ ...seen, onboardingPending: true }, "/dashboard", true)).toBe(
      false,
    );
  });
});
