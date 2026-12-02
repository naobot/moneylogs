/**
 * Themes held to the softer contrast bar: the kasane family keeps close to the dye pairs
 * it is named for, so its muted text needs only 3.5:1 on paper and sheet (every other
 * theme: 5:1), and its links 3.5:1 (others: 4.5:1). Read by theme-inks.mjs and
 * link-accent.mjs; keep in step with the kasane family in src/utils/theme.ts.
 */
export const SOFT_THEMES = new Set(["wisteria", "coral", "ochre", "persimmon"]);

/** The lowest contrast allowed for --ink-muted on paper and sheet. */
export const mutedMin = (soft) => (soft ? 3.5 : 5);
