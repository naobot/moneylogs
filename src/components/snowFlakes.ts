// The flakes themselves, shared by Snowfall (the page) and the share cards
// (renderCard), with no imports so the card layout stays pure.

/**
 * Old-school flakes: mostly small ones (dots, stars), the odd bigger one. ASCII and
 * Latin-1 only, all in Hack, so no phone turns one into an emoji (no ❄).
 */
const CHARS = [".", ".", "·", "*", "*", "+", "'", "`", ",", ":", "°", "o", "x", "×"];
const FLAKE_COUNT = 36;

/** A fixed shuffle (not Math.random), so the flakes are the same on every render. */
const unit = (n: number) => {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
};

export type Flake = {
  char: string;
  /** Across the screen, 0–100 (vw). */
  left: number;
  /** Seconds to fall the whole screen. */
  duration: number;
  /** Seconds into its fall when the page opens, so the screen starts full. */
  offset: number;
  /** How far it sways sideways, in em. */
  drift: number;
  opacity: number;
};

export const FLAKES: readonly Flake[] = Array.from({ length: FLAKE_COUNT }, (_, i) => {
  const duration = 14 + unit(i + 1) * 14;
  return {
    char: CHARS[Math.floor(unit(i + 101) * CHARS.length)],
    left: Math.round(unit(i + 201) * 1000) / 10,
    duration: Math.round(duration * 10) / 10,
    offset: Math.round(unit(i + 301) * duration * 10) / 10,
    drift: Math.round((unit(i + 401) * 4 - 2) * 10) / 10,
    opacity: Math.round((0.5 + unit(i + 501) * 0.5) * 100) / 100,
  };
});

/** How far along its sway each flake is when the page opens, 0…1 of its drift (eased, as in Snowfall.scss). */
export const swayAtStart = (flake: Flake): number => {
  const half = flake.duration / 4;
  const phase = (flake.offset / half) % 2;
  const t = phase < 1 ? phase : 2 - phase;
  // ease-in-out, near enough
  return t * t * (3 - 2 * t);
};

/** How far down its fall each flake is when the page opens, 0…1. */
export const fallAtStart = (flake: Flake): number => flake.offset / flake.duration;
