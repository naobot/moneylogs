import dayjs from "@/utils/configuredDayjs";

/**
 * A Santa hat for avatars, from 1 to 26 December (Boxing Day) (the device's date, either hemisphere):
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
  date.month() === 11 && date.date() <= 26;

/**
 * In the app, where avatars have no frame: the brim on the head, this many hat cells
 * above the avatar's top row (the card's frame adds about two cells of room).
 */
export const SANTA_HAT_IN_APP_UP = 5;

/** How long a tap keeps an avatar's hat on (touch can't hover). */
export const SANTA_HAT_TAP_MS = 2000;

/**
 * The hat's left column on an avatar grid `size` cells wide, on a whole cell: the brim as
 * near centred as it can be (13 cells on an even grid sit half a cell to one side). Half
 * a cell is half a pixel on a 30px avatar, which crispEdges rounds differently in each
 * place: thin or missing columns.
 */
export const santaHatLeft = (size: number): number =>
  Math.round(size / 2 - SANTA_HAT_AT.brimCentre);

/**
 * An avatar's grid wearing the hat, SANTA_HAT_IN_APP_UP rows taller (the hat pokes out
 * above, so draw it that many cells up): the hat's ink where it has ink, nothing where
 * it has paper (the avatar doesn't show through, in whatever ink), the avatar elsewhere.
 * One plain grid, drawn as one path: no mask for the browser to keep repainting.
 */
export const withSantaHat = (grid: readonly string[]): string[] => {
  const size = grid[0]?.length ?? 0;
  const left = santaHatLeft(size);
  const rows = [...Array<string>(SANTA_HAT_IN_APP_UP).fill(".".repeat(size)), ...grid];
  return rows.map((row, y) =>
    Array.from(row, (cell, x) => {
      const hat = SANTA_HAT[y]?.[x - left];
      return hat === "#" ? "#" : hat === "+" ? "." : cell;
    }).join(""),
  );
};
