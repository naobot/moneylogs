import dayjs from "@/utils/configuredDayjs";

/** Snow falls from 21 December to 21 February, both days included, on the device's date. */
export const isSnowSeason = (date: dayjs.Dayjs): boolean => {
  const month = date.month() + 1;
  const day = date.date();
  return (month === 12 && day >= 21) || month === 1 || (month === 2 && day <= 21);
};

/** Old-school ASCII flakes: mostly dots and stars, the odd bigger one. */
const CHARS = [".", "*", ".", "+", "'", "*", ".", "o"];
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
