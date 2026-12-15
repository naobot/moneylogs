import dayjs from "@/utils/configuredDayjs";

/**
 * A Santa hat for the avatar on share cards, from 1 to 21 December (the device's date,
 * either hemisphere). "#" is ink, "+" paper (it covers the photo's frame line), "." nothing.
 * The cone is checkered, for red in one ink; its tip flops over to a pom-pom.
 */
export const SANTA_HAT: readonly string[] = [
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

/**
 * Where the hat sits, in hat cells: its brim (columns 0–12) centred on the photo, and
 * the frame's top edge across the cone two rows above the brim, so the brim sits on the
 * head inside the frame and the rest pokes out above it (no higher than the room under the
 * header).
 */
export const SANTA_HAT_AT = { brimCentre: 6.5, up: 7 };

export const isSantaHatDay = (date: dayjs.Dayjs): boolean =>
  date.month() === 11 && date.date() <= 21;
