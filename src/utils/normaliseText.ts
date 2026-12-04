// Letters that NFD doesn't decompose into a base letter + accent.
const FOLDS: Record<string, string> = {
  ß: "ss",
  æ: "ae",
  œ: "oe",
  ø: "o",
  ł: "l",
  đ: "d",
  ð: "d",
  þ: "th",
  ı: "i",
};

/**
 * Text as every typed search in the app compares it: lowercase, no accents or apostrophes,
 * separators as single spaces. So "zurich" finds "Zürich", "xian" finds "Xi’an",
 * "new-york" finds "New York", and "cafe" finds "Café".
 *
 * Used by the place picker (citySearch.ts), the note autocomplete (noteSuggest.ts) and
 * log search (entrySearch.ts). The note suggestions' server keys use a copy,
 * noteKey() in functions/src/noteSuggestionsPlan.ts; a test there checks the two agree.
 */
export const normaliseText = (s: string): string =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[ßæœøłđðþı]/g, (c) => FOLDS[c] ?? c)
    .replace(/['’‘`]/g, "")
    .replace(/[\s\-_/.]+/g, " ")
    .trim();
