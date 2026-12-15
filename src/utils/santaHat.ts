import dayjs from "@/utils/configuredDayjs";

/**
 * A Santa hat for avatars, from 1 to 21 December (the device's date, either hemisphere):
 * on share cards, and in the app on hover (Avatar). "#" is ink, "+" paper (it covers the photo's frame line), "." nothing.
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

/**
 * In the app, where avatars have no frame: the brim on the head, this many hat cells
 * above the avatar's top row (the card's frame adds about two cells of room).
 */
export const SANTA_HAT_IN_APP_UP = 5;

/** How long a tap keeps an avatar's hat on (touch can't hover). */
export const SANTA_HAT_TAP_MS = 2000;

/** The hat's ink cells, and every cell it covers (ink or paper), as pixel grids. */
export const SANTA_HAT_INK = SANTA_HAT.map((row) => row.replace(/\+/g, "."));
export const SANTA_HAT_COVER = SANTA_HAT.map((row) => row.replace(/\+/g, "#"));
