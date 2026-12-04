import type { NoteSuggestion } from "@/types/ledger";
import { normaliseText } from "@/utils/normaliseText";

/** How many suggestions the note field lists at most. */
export const MAX_NOTE_MATCHES = 6;

/**
 * Your past notes that fit what's typed into the entry form's note, best first: notes
 * starting with it, then ones with a word starting with it, then any containing it; each
 * group by how often, then how lately, you've used it. Only notes logged the same way
 * (spent or received), and never the note exactly as typed.
 *
 * Matches each note's own text, not the key the server stored it under, so a change to
 * how the server builds keys can't make the list miss notes.
 */
export const matchNotes = (
  suggestions: Readonly<Record<string, NoteSuggestion>>,
  typed: string,
  credit: boolean,
  limit = MAX_NOTE_MATCHES,
): NoteSuggestion[] => {
  const q = normaliseText(typed);
  if (!q) return [];
  const ranked: { s: NoteSuggestion; rank: number }[] = [];
  for (const s of Object.values(suggestions)) {
    if ((s.kind === "credit") !== credit) continue;
    const key = normaliseText(s.note);
    if (key === q) continue;
    const rank = key.startsWith(q) ? 0 : key.includes(` ${q}`) ? 1 : key.includes(q) ? 2 : -1;
    if (rank >= 0) ranked.push({ s, rank });
  }
  return ranked
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        b.s.count - a.s.count ||
        (a.s.lastDate < b.s.lastDate ? 1 : a.s.lastDate > b.s.lastDate ? -1 : 0),
    )
    .slice(0, limit)
    .map((r) => r.s);
};
