/** One earlier use of a note: its text and the date of the transaction it was on (ISO string). */
export interface NoteUse {
  note: string;
  date: string;
}

export const MAX_NOTE_SUGGESTIONS = 3;

/**
 * Earlier notes that start with what is typed, best first: most used, then most recently used, then
 * alphabetical. Case and surrounding spaces are ignored, both when matching and when counting uses;
 * the spelling returned is the most recent one. A note spelled exactly like the typed text is left out.
 * Matching is done here and not in SQL because SQLite only ignores the case of ASCII letters.
 */
export const rankNoteSuggestions = (
  history: NoteUse[],
  typed: string,
  limit: number = MAX_NOTE_SUGGESTIONS
): string[] => {
  const query = typed.trimStart();
  const prefix = query.toLocaleLowerCase();
  if (!prefix) return [];

  const groups = new Map<string, { spelling: string; count: number; lastUsed: string }>();
  for (const { note, date } of history) {
    const spelling = note.trim();
    const key = spelling.toLocaleLowerCase();
    if (!key.startsWith(prefix)) continue;

    const group = groups.get(key);
    if (!group) {
      groups.set(key, { spelling, count: 1, lastUsed: date });
      continue;
    }
    group.count += 1;
    if (date > group.lastUsed) {
      group.lastUsed = date;
      group.spelling = spelling;
    }
  }

  return [...groups.values()]
    .filter((group) => group.spelling !== query)
    .sort(
      (a, b) =>
        b.count - a.count ||
        b.lastUsed.localeCompare(a.lastUsed) ||
        a.spelling.localeCompare(b.spelling)
    )
    .slice(0, limit)
    .map((group) => group.spelling);
};
