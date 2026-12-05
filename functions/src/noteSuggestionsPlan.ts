/**
 * The note suggestions behind the financial log's note autocomplete: one doc per member per
 * log, ledgers/{ledgerId}/noteSuggestions/{uid}, listing the distinct notes that member has
 * written there with the category they last used it for. Kept by the updateNoteSuggestions
 * trigger (noteSuggestions.ts) and built from scratch by
 * scripts/backfill-note-suggestions.ts.
 *
 * Counts are never adjusted per event: each entry write recounts the notes it touched from
 * the entries there now (noteSuggestions.ts), so the order and repeats of trigger events
 * can't skew them, and a note's wording and category always come from its latest
 * surviving entry.
 *
 * Pure: no Firestore here.
 */

export type NoteSuggestion = {
  /** The note as last written (the key is its normalised form). */
  note: string;
  categoryId: string;
  /** Set when the last use was money in. */
  kind?: "credit";
  /** Entries with this note, which ranks suggestions. */
  count: number;
  /** YYYY-MM-DD of the latest entry with this note. */
  lastDate: string;
  /**
   * Every exact spelling of the note seen ("Coffee", "coffee"), which is how its entries
   * are found again: entries carry the note as written, not its key. At most MAX_VARIANTS.
   */
  variants: string[];
};

export type NoteSuggestions = Record<string, NoteSuggestion>;

/** The doc keeps this many notes; the oldest, least used go first. */
export const MAX_NOTE_SUGGESTIONS = 300;

/** Spellings kept per note: Firestore's limit on an `in` filter. */
export const MAX_VARIANTS = 30;

/** What a recount reads from an entry. */
export type SuggestibleEntry = {
  note?: unknown;
  categoryId?: unknown;
  kind?: unknown;
  date?: unknown;
  authorUid?: unknown;
};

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
 * The key a note is stored and matched under: lowercase, no accents or apostrophes, runs of
 * separators as one space. A copy of normaliseText() in src/utils/normaliseText.ts, which
 * the client matches with (noteSuggestionsPlan.test.ts checks they agree). The client
 * matches each note's own text, so a drift here would only split or merge counts.
 */
export const noteKey = (s: string): string =>
  s
    .toLowerCase()
    .normalize("NFD")
    // Only Latin-style accents (é → e). Other scripts' marks are part of the word: kana
    // voicing (パン isn't ハン), Indic vowel signs (चाय). NFC then puts back what NFD split
    // that wasn't an accent: those, and Hangul syllables (NFD breaks 라면 into jamo).
    .replace(/[\u0300-\u036f]/g, "")
    .normalize("NFC")
    .replace(/[ßæœøłđðþı]/g, (c) => FOLDS[c] ?? c)
    .replace(/['’‘`]/g, "")
    .replace(/[\s\-_/.]+/g, " ")
    .trim();

/** A note an entry counts towards: its key, and its spelling exactly as stored. */
export type NoteUse = { key: string; variant: string };

/**
 * The note an entry by `uid` counts towards; null when it counts for nothing (no note, or
 * someone else's). Scheduled payments count too: their label is the note they log.
 */
export const noteUse = (entry: SuggestibleEntry | undefined, uid: string): NoteUse | null => {
  if (!entry || entry.authorUid !== uid || typeof entry.note !== "string") return null;
  const key = noteKey(entry.note);
  return key ? { key, variant: entry.note } : null;
};

/** The fields of an entry a suggestion shows: a change to any other needs no recount. */
const shown = (entry: SuggestibleEntry | undefined) =>
  entry && [entry.note, entry.categoryId, entry.kind ?? null, entry.date, entry.authorUid];

/**
 * The notes `uid`'s suggestions must recount after an entry was created (no `before`),
 * edited, or deleted (no `after`), each with every spelling to look its entries up by:
 * what the doc knows plus the entry's own. Empty when nothing a suggestion shows changed.
 */
export const notesToRecount = (
  notes: NoteSuggestions,
  before: SuggestibleEntry | undefined,
  after: SuggestibleEntry | undefined,
  uid: string,
): { key: string; variants: string[] }[] => {
  if (JSON.stringify(shown(before)) === JSON.stringify(shown(after))) return [];
  const byKey = new Map<string, Set<string>>();
  for (const use of [noteUse(before, uid), noteUse(after, uid)]) {
    if (!use) continue;
    const variants = byKey.get(use.key) ?? new Set(notes[use.key]?.variants ?? []);
    variants.add(use.variant);
    byKey.set(use.key, variants);
  }
  return [...byKey].map(([key, variants]) => ({
    key,
    // The entry's own spelling was added last: keep it if over the limit.
    variants: [...variants].slice(-MAX_VARIANTS),
  }));
};

/** What a recount found: how many entries use the note, and the latest of them. */
export type Recount = { count: number; latest: SuggestibleEntry | null };

/**
 * `notes` with one note set from a recount of its entries: gone when none are left, else
 * the latest entry's wording, category and kind with the count. Capped.
 */
export const applyRecount = (
  notes: NoteSuggestions,
  key: string,
  variants: string[],
  { count, latest }: Recount,
): NoteSuggestions => {
  const next = { ...notes };
  if (
    !count ||
    !latest ||
    typeof latest.note !== "string" ||
    typeof latest.categoryId !== "string" ||
    typeof latest.date !== "string"
  ) {
    delete next[key];
    return next;
  }
  next[key] = {
    note: latest.note.trim(),
    categoryId: latest.categoryId,
    ...(latest.kind === "credit" ? { kind: "credit" as const } : {}),
    count,
    lastDate: latest.date,
    variants,
  };
  return capSuggestions(next);
};

/** Keep the MAX_NOTE_SUGGESTIONS most recent (then most used) notes. */
export const capSuggestions = (
  notes: NoteSuggestions,
  max = MAX_NOTE_SUGGESTIONS,
): NoteSuggestions => {
  const keys = Object.keys(notes);
  if (keys.length <= max) return notes;
  const kept = keys
    .sort((a, b) => {
      const x = notes[a];
      const y = notes[b];
      if (x.lastDate !== y.lastDate) return x.lastDate < y.lastDate ? 1 : -1;
      return y.count - x.count;
    })
    .slice(0, max);
  return Object.fromEntries(kept.map((k) => [k, notes[k]]));
};

/**
 * Whether `uid` may have a suggestions doc in a log: only while it exists, isn't being
 * deleted, and they're a member. Someone who has left (an account deletion) gets none,
 * even from a trigger or the backfill running late.
 */
export const keepsSuggestions = (
  ledger: { memberUids?: unknown; deleting?: unknown } | undefined,
  uid: string,
) =>
  !!ledger &&
  ledger.deleting !== true &&
  Array.isArray(ledger.memberUids) &&
  ledger.memberUids.includes(uid);

type Dated = SuggestibleEntry & { createdAt?: { toMillis?: () => number } | null };

/** Latest first: by date, then by when it was logged (as the trigger's recount orders). */
const latestFirst = (a: Dated, b: Dated) => {
  const ad = typeof a.date === "string" ? a.date : "";
  const bd = typeof b.date === "string" ? b.date : "";
  if (ad !== bd) return ad < bd ? 1 : -1;
  return (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0);
};

/** One author's suggestions in a log, from all their entries there (the backfill). */
export const buildSuggestions = (entries: ReadonlyArray<Dated>, uid: string): NoteSuggestions => {
  const groups = new Map<string, { variants: Set<string>; entries: Dated[] }>();
  for (const entry of entries) {
    const use = noteUse(entry, uid);
    if (!use) continue;
    const group = groups.get(use.key) ?? { variants: new Set(), entries: [] };
    group.variants.add(use.variant);
    group.entries.push(entry);
    groups.set(use.key, group);
  }
  let notes: NoteSuggestions = {};
  for (const [key, group] of groups) {
    const latest = [...group.entries].sort(latestFirst)[0];
    notes = applyRecount(notes, key, [...group.variants].slice(-MAX_VARIANTS), {
      count: group.entries.length,
      latest,
    });
  }
  return notes;
};
