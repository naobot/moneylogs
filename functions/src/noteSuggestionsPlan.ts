/**
 * The note suggestions behind the financial log's note autocomplete: one doc per member per
 * log, ledgers/{ledgerId}/noteSuggestions/{uid}, listing the distinct notes that member has
 * written there with the category they last used it for. Kept by the updateNoteSuggestions
 * trigger (noteSuggestions.ts) and built from scratch by
 * scripts/backfill-note-suggestions.ts, both through applyEntryChange.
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
};

export type NoteSuggestions = Record<string, NoteSuggestion>;

/** The doc keeps this many notes; the oldest, least used go first. */
export const MAX_NOTE_SUGGESTIONS = 300;

/** What applyEntryChange reads from an entry. */
export type SuggestibleEntry = {
  note?: unknown;
  categoryId?: unknown;
  kind?: unknown;
  date?: unknown;
  authorUid?: unknown;
  scheduleId?: unknown;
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
    .replace(/\p{M}/gu, "")
    .replace(/[ßæœøłđðþı]/g, (c) => FOLDS[c] ?? c)
    .replace(/['’‘`]/g, "")
    .replace(/[\s\-_/.]+/g, " ")
    .trim();

type Use = { key: string; note: string; categoryId: string; credit: boolean; date: string };

/**
 * The suggestion an entry counts towards, for its author `uid`; null when it counts for
 * nothing: no note, someone else's, or logged by a scheduled payment (schedules keep their
 * own labels).
 */
const entryUse = (entry: SuggestibleEntry | undefined, uid: string): Use | null => {
  if (!entry || entry.authorUid !== uid || entry.scheduleId != null) return null;
  if (typeof entry.note !== "string" || typeof entry.categoryId !== "string") return null;
  if (typeof entry.date !== "string") return null;
  const note = entry.note.trim();
  const key = noteKey(note);
  if (!key) return null;
  return {
    key,
    note,
    categoryId: entry.categoryId,
    credit: entry.kind === "credit",
    date: entry.date,
  };
};

const sameUse = (a: Use | null, b: Use | null) =>
  a?.key === b?.key &&
  a?.note === b?.note &&
  a?.categoryId === b?.categoryId &&
  a?.credit === b?.credit &&
  a?.date === b?.date;

const remove = (notes: NoteSuggestions, use: Use) => {
  const current = notes[use.key];
  if (!current) return;
  if (current.count <= 1) delete notes[use.key];
  else notes[use.key] = { ...current, count: current.count - 1 };
};

const add = (notes: NoteSuggestions, use: Use) => {
  const current = notes[use.key];
  // The latest use (ties go to the newest write) sets the wording, category and kind.
  const count = (current?.count ?? 0) + 1;
  if (current && use.date < current.lastDate) {
    notes[use.key] = { ...current, count };
    return;
  }
  notes[use.key] = {
    note: use.note,
    categoryId: use.categoryId,
    ...(use.credit ? { kind: "credit" as const } : {}),
    count,
    lastDate: use.date,
  };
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
 * `uid`'s suggestions after one entry was created (no `before`), edited, or deleted (no
 * `after`). Returns null when nothing changes, so the caller can skip the write.
 *
 * An edit that moves an entry off the latest use of its note leaves the suggestion's
 * category and date as they were: counts and recency only rank suggestions, and the
 * backfill rebuilds them exactly.
 */
export const applyEntryChange = (
  notes: NoteSuggestions,
  before: SuggestibleEntry | undefined,
  after: SuggestibleEntry | undefined,
  uid: string,
): NoteSuggestions | null => {
  const was = entryUse(before, uid);
  const is = entryUse(after, uid);
  if (sameUse(was, is)) return null;
  const next = { ...notes };
  if (was) remove(next, was);
  if (is) add(next, is);
  return capSuggestions(next);
};

/**
 * Whether `uid` may have a suggestions doc in a log: only while they're a member. Someone
 * who has left (an account deletion) gets none, even from a trigger that runs late.
 */
export const keepsSuggestions = (ledger: { memberUids?: unknown } | undefined, uid: string) =>
  Array.isArray(ledger?.memberUids) && ledger.memberUids.includes(uid);

/** Every author's suggestions for one log, from all its entries (the backfill). */
export const buildSuggestions = (
  entries: ReadonlyArray<SuggestibleEntry>,
): Map<string, NoteSuggestions> => {
  const byUid = new Map<string, NoteSuggestions>();
  // Oldest first, so each note ends on its latest use.
  const sorted = [...entries].sort((a, b) =>
    (typeof a.date === "string" ? a.date : "").localeCompare(
      typeof b.date === "string" ? b.date : "",
    ),
  );
  for (const entry of sorted) {
    if (typeof entry.authorUid !== "string") continue;
    const notes = byUid.get(entry.authorUid) ?? {};
    const next = applyEntryChange(notes, undefined, entry, entry.authorUid);
    if (next) byUid.set(entry.authorUid, next);
  }
  return byUid;
};
