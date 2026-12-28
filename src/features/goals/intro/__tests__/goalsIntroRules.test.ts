import { describe, expect, it } from "vite-plus/test";
import { shouldShowGoalsIntro } from "../goalsIntroRules";

describe("shouldShowGoalsIntro", () => {
  const before = { tutorials: {} };

  it("opens on Home for an account from before goals", () => {
    expect(shouldShowGoalsIntro(before, "/dashboard", false)).toBe(true);
  });

  it("not once seen, off Home, during the welcome wizard, or signed out", () => {
    expect(shouldShowGoalsIntro({ tutorials: { goalsIntro: 1 } }, "/dashboard", false)).toBe(false);
    expect(shouldShowGoalsIntro(before, "/goals", false)).toBe(false);
    expect(shouldShowGoalsIntro({ ...before, onboardingPending: true }, "/dashboard", false)).toBe(
      false,
    );
    expect(shouldShowGoalsIntro(null, "/dashboard", false)).toBe(false);
  });

  it("on a preview build, every time", () => {
    expect(shouldShowGoalsIntro({ tutorials: { goalsIntro: 1 } }, "/dashboard", true)).toBe(true);
  });
});
