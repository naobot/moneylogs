import dayjs from "@/utils/configuredDayjs";

/**
 * A Santa hat for the avatar on share cards, from 1 to 21 December (the device's date,
 * either hemisphere). "#" is ink, "+" paper (it covers the photo's frame), "." nothing.
 * The cone is checkered, for red in one ink; its tip flops over to a pom-pom.
 */
export const SANTA_HAT: readonly string[] = [
  "..................",
  "......######......",
  "....###+#+#+##....",
  "...#+#+#+###+##...",
  "...##+#+##.##+#...",
  "...#+#+#+#...#+#..",
  "...##+#+##....##..",
  "..##+#+#+#....###.",
  "..#+#+#+##...#++#.",
  "..##+#+#+#...#++#.",
  "#############.###.",
  "#+++++++++++#.....",
  "#+++++++++++#.....",
  ".###########......",
];

/** Where the hat sits, in hat cells from the photo frame's top-right corner. */
export const SANTA_HAT_AT = { left: 12, up: 7 };

export const isSantaHatDay = (date: dayjs.Dayjs): boolean =>
  date.month() === 11 && date.date() <= 21;
