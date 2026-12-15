import { describe, it, expect } from "vite-plus/test";

import { shouldShowOneOffIntro } from "../oneOffIntroRules";

describe("shouldShowOneOffIntro", () => {
  const unseen = { tutorials: {} };
  const seen = { tutorials: { oneOffIntro: { seconds: 1 } } };

  it("opens once on Home for an account that hasn't seen it", () => {
    expect(shouldShowOneOffIntro(unseen, "/dashboard", false)).toBe(true);
    expect(shouldShowOneOffIntro(seen, "/dashboard", false)).toBe(false);
  });

  it("only on Home, after the welcome wizard, signed in", () => {
    expect(shouldShowOneOffIntro(unseen, "/l/abc", false)).toBe(false);
    expect(shouldShowOneOffIntro({ ...unseen, onboardingPending: true }, "/dashboard", false)).toBe(
      false,
    );
    expect(shouldShowOneOffIntro(null, "/dashboard", false)).toBe(false);
  });

  it("ignores the seen-flag on a preview build, but still only on Home after the wizard", () => {
    expect(shouldShowOneOffIntro(seen, "/dashboard", true)).toBe(true);
    expect(shouldShowOneOffIntro(seen, "/l/abc", true)).toBe(false);
    expect(shouldShowOneOffIntro({ ...seen, onboardingPending: true }, "/dashboard", true)).toBe(
      false,
    );
  });
});
