/// <reference lib="es2022.intl" />
/**
 * Habits from entry notes: the words and short phrases a person keeps writing, however
 * the note around them changes. "coffee", "iced coffee" and "Coffee w/ Sam" all count
 * toward "coffee"; "bubble tea" stays a phrase when it nearly always comes as one.
 *
 * Words come from Intl.Segmenter, so languages written without spaces split too
 * (コーヒーを買った → コーヒー). Folding is noteKey's (lowercase, no accents or
 * apostrophes), so "café" and "Cafe" are one word, shown as most often written.
 * Pure and dependency-free.
 */

import { noteKey } from "./noteSuggestionsPlan";

/**
 * noteKey, recomposed: its NFD step splits Hangul syllables into jamo (라면 → ᄅㅏᄆㅕᆫ),
 * which still compare equal to each other but no longer to the word as typed.
 */
const fold = (s: string): string => noteKey(s).normalize("NFC");

/** Glue words in the languages people here write notes in. Folded, like the keys. */
const STOPWORDS = new Set(
  [
    // English
    "the and for with from at to of in on by or an a my our your me we you it its is was",
    "this that these those some more less too very just also via per off out up into over",
    "w with plus vs etc",
    // French
    "le la les un une des du de et au aux pour avec sur dans par en",
    // Spanish / Portuguese / Italian
    "el los las una unos con para por del al y e o da do das dos il lo gli di",
    // German
    "der die das den dem ein eine und mit fur von zum zur im am",
  ]
    .join(" ")
    .split(" "),
);

/** A Han character carries meaning alone (茶, 肉); a lone kana or letter doesn't. */
const HAN = /^\p{Script=Han}+$/u;
/** Chinese, Japanese and Korean words are short: two characters is already a word (お茶). */
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const HAS_DIGIT = /\d/;

let words: Intl.Segmenter | null = null;
let graphemes: Intl.Segmenter | null = null;
const wordsOf = (note: string): string[] => {
  words ??= new Intl.Segmenter("und", { granularity: "word" });
  return [...words.segment(note)].filter((s) => s.isWordLike).map((s) => s.segment);
};
/** Characters as a reader counts them. */
const lengthOf = (s: string): number => {
  graphemes ??= new Intl.Segmenter("und", { granularity: "grapheme" });
  return [...graphemes.segment(s)].length;
};

/** Whether a folded word can be a habit on its own. */
const isContentWord = (key: string): boolean =>
  !!key &&
  !STOPWORDS.has(key) &&
  !HAS_DIGIT.test(key) &&
  (HAN.test(key) || lengthOf(key) >= (CJK.test(key) ? 2 : 3));

export type NoteTerm = {
  /** Folded, for counting: "coffee", "bubble tea". */
  key: string;
  /** As written in this note: "Coffee", "Bubble Tea". */
  written: string;
  /** A phrase's two words (folded). */
  parts?: [string, string];
};

/**
 * The terms in one note, each once: its content words, and each pair of neighbouring
 * content words as a phrase.
 */
export const noteTerms = (note: string): NoteTerm[] => {
  const words = wordsOf(note).map((written) => ({ written, key: fold(written) }));
  const out = new Map<string, NoteTerm>();
  let previous: NoteTerm | null = null;
  for (const word of words) {
    if (!isContentWord(word.key)) {
      previous = null;
      continue;
    }
    if (!out.has(word.key)) out.set(word.key, word);
    if (previous) {
      // Neighbours in the note, joined the way the language writes them.
      const spaced = /\s/.test(note) && !HAN.test(word.key) && !HAN.test(previous.key);
      const sep = spaced ? " " : "";
      const key = `${previous.key}${sep}${word.key}`;
      if (!out.has(key)) {
        out.set(key, {
          key,
          written: `${previous.written}${sep}${word.written}`,
          parts: [previous.key, word.key],
        });
      }
    }
    previous = word;
  }
  return [...out.values()];
};

export type NoteHabit = {
  /** As most often written: "coffee", "Bubble tea". */
  term: string;
  /** Entries whose note has it. */
  count: number;
  /** Up to three of those notes, most frequent first, other than the term alone. */
  examples: string[];
};

/** A phrase replaces its words when at least this share of their uses are the phrase. */
export const PHRASE_SHARE = 0.8;

/** How many example notes a habit keeps. */
export const HABIT_EXAMPLES = 3;

/**
 * The terms most notes have, best first. A phrase wins over its words when they nearly
 * always come together ("bubble tea"); otherwise the word wins ("coffee" over "iced
 * coffee"). A term inside an earlier pick is left out, so the list never repeats itself.
 */
export const topHabits = (notes: ReadonlyArray<string>, limit: number): NoteHabit[] => {
  const counts = new Map<string, { count: number; spellings: Map<string, number> }>();
  const phraseParts = new Map<string, [string, string]>();
  const notesWith = new Map<string, Map<string, number>>();
  for (const raw of notes) {
    const note = raw.trim();
    if (!note) continue;
    for (const { key, written, parts } of noteTerms(note)) {
      if (parts) phraseParts.set(key, parts);
      const row = counts.get(key) ?? { count: 0, spellings: new Map<string, number>() };
      row.count += 1;
      row.spellings.set(written, (row.spellings.get(written) ?? 0) + 1);
      counts.set(key, row);
      const examples = notesWith.get(key) ?? new Map<string, number>();
      examples.set(note, (examples.get(note) ?? 0) + 1);
      notesWith.set(key, examples);
    }
  }

  const isPhrase = (key: string) => phraseParts.has(key);

  // A phrase stands only when its words rarely come without it.
  const standing = [...counts.entries()].filter(([key, { count }]) => {
    if (!isPhrase(key)) return true;
    return (phraseParts.get(key) ?? []).every(
      (part) => count >= PHRASE_SHARE * (counts.get(part)?.count ?? 0),
    );
  });
  // …and then its words step aside for it.
  const covered = new Set(
    standing.filter(([key]) => isPhrase(key)).flatMap(([key]) => phraseParts.get(key) ?? []),
  );

  const ranked = standing
    .filter(([key]) => !covered.has(key))
    .sort((a, b) => b[1].count - a[1].count || a[0].length - b[0].length);

  // A term's words: a phrase's two, or the word itself.
  const wordsIn = (key: string): string[] => phraseParts.get(key) ?? [key];
  const picked: NoteHabit[] = [];
  const pickedWords = new Set<string>();
  for (const [key, { count, spellings }] of ranked) {
    if (picked.length >= limit) break;
    if (wordsIn(key).some((w) => pickedWords.has(w))) continue;
    const term = [...spellings].sort((a, b) => b[1] - a[1])[0][0];
    const examples = [...(notesWith.get(key) ?? [])]
      .filter(([note]) => fold(note) !== key)
      .sort((a, b) => b[1] - a[1])
      .slice(0, HABIT_EXAMPLES)
      .map(([note]) => note);
    picked.push({ term, count, examples });
    wordsIn(key).forEach((w) => pickedWords.add(w));
  }
  return picked;
};
