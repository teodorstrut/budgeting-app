# Feature: note suggestions on Add / Edit Transaction

Status: implemented 2026-12-26 (design agreed with the owner the same day). Checked in the Android emulator on one screen size (1080 x 2400); a smaller phone is still to be checked.

## Functional description

While a person types a note, the app offers notes they have already used in the same category. Tapping one fills the Note field.

Example: the Transport category has earlier transactions with the note "Bus". Typing `b` or `B` opens a dropdown under the field with **Bus** in it. Tapping it sets the note to "Bus".

### Behaviour

| # | Rule |
|---|---|
| 1 | Suggestions appear in a dropdown under the Note field while it is focused and holds at least one character other than spaces. An empty field shows nothing. The dropdown **floats over** what is below it; nothing on the form moves |
| 2 | A note matches when it **starts with** the typed text, ignoring case. "B" matches "Bus" and "bus ticket", not "School bus" |
| 3 | Candidates come from transactions of the **selected category** and the selected type (expense or income). With no category, they come from uncategorised transactions of that type |
| 4 | Order: most often used first, then most recently used, then alphabetical |
| 5 | At most **3** suggestions |
| 6 | Notes that differ only in case or surrounding spaces count as one. The spelling shown is the most recent one |
| 7 | A note identical to what is already in the field is not offered. A different capitalisation is ("bus" typed, "Bus" offered) |
| 8 | Tapping a suggestion replaces the whole note and closes the dropdown and the keyboard. Tapping the field again allows editing the text. Nothing is saved until Save / Update |
| 9 | Changing the category or the type refreshes the suggestions. The typed text is kept |
| 10 | When editing, the edited transaction does not count, so it never suggests its own note |
| 11 | The dropdown also closes when the field loses focus or the keyboard is hidden, so it does not stay over the date field. Typing opens it again |
| 12 | Ignoring the suggestions changes nothing: any note can still be typed |

### Not included

- Suggestions on Split Bill (no category is chosen when its note is typed).
- Inline greyed-out completion inside the field.
- Filling in amount, category or date from a suggestion.
- Matching inside a note, fuzzy matching, or ignoring diacritics ("s" does not match "ș").
- Managing or hiding individual suggestions.

## Technical design

No schema change, no new dependency, no new setting.

### Data

`database/repositories/transactionRepository.ts`, new method:

```ts
getNoteHistory(categoryId: number | null, type: 'income' | 'expense', excludeId?: number)
  : { note: string; date: string }[]
```

```sql
SELECT note, date FROM transactions
WHERE categoryId IS ? AND type = ?
  AND note IS NOT NULL AND TRIM(note) <> ''
  AND id IS NOT ?
ORDER BY date DESC, id DESC
```

`IS ?` handles the uncategorised case (`NULL`), and `id IS NOT NULL` keeps every row when nothing is excluded. The existing `idx_transactions_categoryId` index covers the lookup.

Read-only rows (from another owner through Sheets sync) are **included** on purpose: after a reinstall or new phone, a person's own history comes back as read-only (see [phase-1-backup.md](../v2/tech/phase-1-backup.md), section 2), and leaving those rows out would leave the list nearly empty.

`services/transactionService.ts` exposes it as `getNoteHistory`, so the screen keeps the `app` → `services` → `repositories` layering.

### Ranking

New pure function, `utils/noteSuggestions.ts`:

```ts
rankNoteSuggestions(history: { note: string; date: string }[], query: string, limit = 3): string[]
```

1. `prefix = query.trimStart().toLocaleLowerCase()`; return `[]` if empty.
2. Group rows by `note.trim().toLocaleLowerCase()`, keeping the count, the latest date and that row's spelling.
3. Keep groups whose key starts with `prefix`; drop one whose spelling equals `query`.
4. Sort by count, then latest date, then spelling. Return the first `limit`.

Matching is done in JavaScript because SQLite's `LOWER` and `LIKE` only fold ASCII letters.

### UI

New `components/ui/NoteSuggestions.tsx`: a dropdown using theme colors, positioned absolutely, rendering nothing for an empty list.

```ts
{ suggestions: string[]; onSelect: (note: string) => void; style?: StyleProp<ViewStyle> } // style: where to put it
```

Each row is a `TouchableOpacity` with `testID="note-suggestion-<index>"`, `accessibilityRole="button"` and `accessibilityLabel="Use note <text>"`. Long notes are cut to one line (`numberOfLines={1}`).

Changes in `app/add.tsx`:

- `suggestionsOpen` state. Focusing (which still calls `calc.close`) and typing set it; blur, choosing a suggestion and `keyboardDidHide` clear it. The keyboard event is needed because on Android the keyboard can be hidden while the field keeps the focus.
- `history = useMemo(() => transactionService.getNoteHistory(categoryId, type, editId), [categoryId, type, editId])`: one query per category change, not per keystroke.
- `suggestions = suggestionsOpen ? rankNoteSuggestions(history, note) : []`.
- `<NoteSuggestions>` is the last child of the scroll content, placed at the measured bottom of the Note input (`onLayout` of the card and the input). It is not nested in the card or next to the input: Android reports the part of a view that sticks out of its parent as not visible, which would hide the rows from TalkBack and Maestro.

The screen's `ScrollView` already has `keyboardShouldPersistTaps="handled"`, so one tap on a suggestion applies it without first closing the keyboard.

### Tests

The coverage gate (90% lines and branches) applies to all new files.

| File | Cases |
|---|---|
| `tests/utils/noteSuggestions.test.ts` | empty and space-only query; case-insensitive prefix; no mid-word match; grouping and latest spelling; all three sort keys; limit; exact match hidden, other capitalisation offered; non-ASCII letters |
| `tests/database/repositories/transactionRepository.test.ts` | category and type filter; uncategorised; blank and `NULL` notes skipped; `excludeId`; read-only rows included |
| `tests/components/simpleComponents.test.tsx` | renders the rows, reports the tapped note, floats (absolute position) where told, renders nothing when empty |
| `tests/app/add.test.tsx` | hidden until focused and typed; placed under the field and outside the card; tap fills the note and Save stores it; closes on choice (with the keyboard) and on keyboard hide, reopens on typing; category and type change refresh; edit excludes itself |

### Manual checks

- With the keyboard open, the dropdown is visible on a small phone and one tap applies a suggestion, the third row included.
- Choose a category (the app focuses the note), type one letter, tap a suggestion, save.

### Docs updated with it

`FUNCTIONAL.md` (Add / Edit Transaction), `TECHNICAL.md` (repository methods, component library), `MANUAL_TESTING.md` (Add / Edit Transaction).

