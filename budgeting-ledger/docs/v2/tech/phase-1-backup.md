# Phase 1 technical analysis: backup and restore

> **Note, 2026-12-26:** Google Sheets sync was removed from the app after this phase ([PLAN.md](../PLAN.md) 2.11). What this document says about Sheets rows, `ownerKey`, tombstones and `lastSync` (D3, D4, Q1) describes the version of that time. Today the file holds every row on the phone, and the file format is unchanged.

Status: draft 0.1, 2026-12-26. Belongs to [PLAN.md](../PLAN.md), Phase 1 and section 2.9. All steps are done (1.8 by the owner), see section 12; what the work corrected in this document is listed in 12.3. Every claim marked **(validate)** is something I could not confirm from here and that the first task of the phase must check. Decisions that need the owner are in section 11.

## 1. What Phase 1 delivers

1. **Export:** one button writes everything the person has locally (categories, budgets, transactions, month start day, theme) to one plain JSON file, in a folder the person chooses.
2. **Import:** one button reads such a file, checks it, shows what it contains and what it will replace, and after a confirmation replaces everything in one database transaction.
3. **A test suite that makes both of these trustworthy**, because (owner, 2026-12-26) this feature is the only protection for the owner's data and must be tested thoroughly.

It adds no option, no partial export, no merge, no encryption, no automatic or scheduled backup, no cloud upload. If a request would add one of those, the answer is no (owner, 2026-12-26: as simple as possible).

## 2. The repository today (findings)

| Finding | Evidence | Consequence |
|---|---|---|
| All SQL goes through a wrapper with four synchronous methods (`execSync`, `runSync`, `getAllSync`, `getFirstSync`). There is no transaction helper; the code uses manual `BEGIN` / `COMMIT` / `ROLLBACK` (`transactionService.deleteTransaction`, `budgetService.saveBudgets`) | `database/connection.ts`, `GOTCHAS.md` "Database" | Export and import use the same manual pattern. SQLite does not nest transactions, so neither may be called from inside another |
| Five tables: `categories` (id, emoji, name, type, ownerKey, isAdopted), `transactions` (id, amount, type, categoryId, note, date, createdAt, updatedAt, ownerKey, isReadOnly), `budgets` (id, categoryId UNIQUE, amount), `settings` (key/value), `sync_deletions`, `sync_configs` | `database/schema.ts` | Export reads the first three and two settings keys. The other three are Sheets machinery |
| `settings` holds the two preferences as text under the keys `monthStartDay` (1 to 28) and `theme` (`light` or `dark`; absent means "follow the system"), next to about a dozen Google Sheets keys, among them the random `googleSyncOwnerKey` | `constants/settings.ts`, `settingsService`, `ThemeProvider` | Settings are exported by **whitelist** (these two keys, nothing else), never by "everything except". A future settings key can then never leak into a backup by accident |
| `ThemeProvider` keeps the theme in React state, read from the database once on mount. `useMonthAnchor`, `useCurrentMonthPeriod` and `app/settings.tsx` read `monthStartDay` into state on mount (some re-read on focus) | `providers/ThemeProvider.tsx`, `hooks/` | After an import the visible theme must be re-read through `reloadColorScheme` (12.3), and the app must return to the home screen so screens re-read their data. A test checks both |
| Rows from the person's own phone have `ownerKey` NULL and `isReadOnly` 0. Rows pulled from the Google Sheet that belong to another `ownerKey` are stored with `isReadOnly` 1 and the other `ownerKey`; their categories have `ownerKey` set and `isAdopted` 0 until adopted | `transactionRepository.upsertForeignTransaction`, `categoryRepository.getOrCreateForeignCategory`, `syncService.pullForeignRowsFromSheet` | "Own rows only" (owner decision) means `isReadOnly = 0`. See the new-phone consequence in the next row |
| **The `ownerKey` is a random UUID per install with no recovery.** On a new phone (or after reinstalling) all earlier rows of the same person come back from the Sheet as **read-only rows of another owner** | `GOTCHAS.md` "Sync", `settingsService.ensureSyncOwnerKey` | An export made on the new phone does **not** contain the history that arrived through Sheets, by the "own rows only" rule. This is the owner's own situation. See decision Q1 in section 11 |
| `getOrCreateForeignCategory` attaches a foreign transaction to one of the person's own categories when name and emoji match | `GOTCHAS.md` "Sync" | Such a category is the person's own (`ownerKey` NULL) and is exported; the foreign transaction is not |
| Sheets sync keys are `ownerKey::<local transaction id>`; deletions are recorded in `sync_deletions(transactionId)`; an incremental sync sends rows whose `updatedAt` is later than `sync_configs.lastSync`; with no `lastSync` it does a full sync | `syncService.ts:55,380-415`, `transactionRepository.getChangedSince` | Import must keep the ids (so keys stay stable), clear stale tombstones (an old tombstone for id 17 would delete the Sheet row of the newly imported transaction 17) and clear `lastSync` (so imported rows with old `updatedAt` are sent). See 5.3 |
| `DEFAULT CURRENT_TIMESTAMP` writes `YYYY-MM-DD HH:MM:SS` (not ISO) into `createdAt` and `updatedAt` when the app did not set them | `GOTCHAS.md` "Database" | The file stores timestamps **exactly as stored**, so a round trip is exact. The validator accepts both forms |
| `expo-file-system` 58.0.15 (MIT) is already in the dependency tree (a dependency of `expo`) but not declared in `package.json`. Its current API has `File.pickFileAsync()` (system file picker), `Directory.pickDirectoryAsync()` (system folder picker, Android Storage Access Framework) and `directory.createFile(name, mimeType)`. `expo-sharing` and `expo-document-picker` are in Expo's SDK 58 list (MIT) but not installed | `node_modules/expo-file-system/build/*.d.ts`, `expo/bundledNativeModules.json`, `npm view` | One library is enough. **(validate)** the exact method names and the read/write calls on `File` (`text()`, `write()`) on the installed version before writing code |
| Android auto-backup rules are customised by `withBackupRules`; the database key lives in SecureStore and is per install | `app.config.js`, `database/connection.ts` | The database file cannot be copied between phones, which is exactly why this feature is a JSON export. Nothing here touches the key |
| On web the database wrapper is a stub that stores nothing | `database/connection.ts` | Backup is Android only (PLAN). The buttons are not shown on web |
| Tests run real SQL on in-memory better-sqlite3 through `tests/support/db.ts`; builders in `tests/support/factories.ts` insert with plain SQL; time zone is pinned (UTC, plus `npm run test:tz` for Los Angeles and Auckland); the coverage gate is 90/90 with a reviewed exclusion list | `jest.config.js`, `tests/support/`, `scripts/test-timezones.js` | New code joins the gate with **no exclusions** (owner, 2026-12-26) |
| `tests/support/fixtures/baseline.ts` (Phase 0 section 4.4) **does not exist yet** | `tests/support/` listing | Created in step 1.2 below; its hand-calculated totals are the round-trip oracle |
| Maestro flows run on an Android emulator in CI; `npm run check:e2e` statically checks flows and test ids; Phase 0's rule: no test-only code paths in app builds | `.maestro/`, `scripts/check-maestro-flows.js`, memory rule "test isolation" | The file picker cannot be bypassed with a test switch. Either Maestro drives the real system dialogs or that one step is a manual check (section 9) |

## 3. Decisions made in this document

These follow from the plan and the owner's instructions. The owner can overrule any of them.

| # | Decision | Why |
|---|---|---|
| D1 | The only new dependency is **`expo-file-system`**, declared in `package.json` at the version Expo's list names (`~58.0.15`). Export saves with the folder picker, import reads with the file picker. `expo-sharing` is added only if the spike (step 1.1) shows the folder picker is unreliable on the emulator | Smallest possible change: no new licence to review, no new native module beyond one that is already built into the app |
| D2 | **Ids are kept.** Categories and transactions keep their `id` in the file and on import. `budgets.id` is not exported (nothing joins on it, `GOTCHAS.md`); a budget is identified by its `categoryId` | Stable Sheets sync keys; references stay simple; exact round trip |
| D3 | **Own rows only**, defined as `transactions.isReadOnly = 0`. A category is exported when it is the person's own (`ownerKey` IS NULL or `isAdopted` = 1), **or** when an exported transaction or a budget points to it. It is written as an ordinary category (no `ownerKey`, no `isAdopted`). Budgets are exported when their category is | The rule the owner agreed on 2026-12-26, plus the one addition needed so the file can never contain a dangling reference |
| D4 | Import **replaces** categories, budgets and transactions and sets the two preferences. It does **not touch** the Sheets configuration, the Sheets `ownerKey`, tokens or the database key. It **does** clear `sync_deletions` and `sync_configs.lastSync` (so the next sync is a full one) | "Replace everything" applies to what the file contains. Wiping the Sheets connection would be a surprise; leaving stale sync state would corrupt the Sheet |
| D5 | The file has a header with `app`, `formatVersion` (integer, 1 now), `exportedAt`, `appVersion` and **`counts`**. The importer rejects a file whose arrays do not match `counts` | Catches a file that was cut or hand-edited without making the format complicated. No checksum (a checksum would make a deliberate hand edit impossible and adds nothing the structure checks do not) |
| D6 | The importer accepts format versions 1 up to the current one and **rejects a newer one** with a message to update the app. Older versions are brought to the current shape by a chain of small pure functions (`upgradeV1ToV2` and so on). Every released version has a frozen file in `tests/support/fixtures/` that must always import | PLAN 2.9; Phase 3 raises the version |
| D7 | Amounts are JSON numbers; text is stored as is (no trimming, no normalising); key order and row order are fixed (categories by `id`, budgets by `categoryId`, transactions by `id`); pretty-printed with two spaces | Exporting the restored data gives **the same bytes** as the first export, which is the strongest cheap proof the round trip lost nothing |
| D8 | File name `budgeting-ledger-backup-YYYY-MM-DD.json` (local date). The user can rename it. The importer does not look at the name | Findable, sorted by date, no information about the person |
| D9 | Hard limit of 50 MB on the file the importer will read | Protects the phone from a wrong huge file; real data is a few hundred KB (about 150 bytes per transaction) |
| D10 | The export is written by the app only when the person taps Export; there is no automatic backup | Simplicity (owner) |

## 4. The file format, version 1

Version 2 (2026-12-26) adds `household` and `remoteId`: [phase-3-data-layer.md](./phase-3-data-layer.md) section 6.

```json
{
  "app": "budgeting-ledger",
  "formatVersion": 1,
  "exportedAt": "2026-12-26T09:30:00.000Z",
  "appVersion": "1.0.0",
  "counts": { "categories": 2, "budgets": 1, "transactions": 2 },
  "settings": { "monthStartDay": 15, "theme": "dark" },
  "categories": [
    { "id": 1, "emoji": "🍎", "name": "Groceries", "type": "expense" },
    { "id": 6, "emoji": null, "name": "Salary", "type": "income" }
  ],
  "budgets": [
    { "categoryId": 1, "amount": 400 }
  ],
  "transactions": [
    { "id": 1, "amount": 12.5, "type": "expense", "categoryId": 1, "note": "Weekly shop", "date": "2026-12-20T18:04:00.000Z", "createdAt": "2026-12-20T18:04:10.123Z", "updatedAt": "2026-12-20T18:04:10.123Z" },
    { "id": 2, "amount": 3000, "type": "income", "categoryId": null, "note": null, "date": "2026-12-01T00:00:00.000Z", "createdAt": "2026-12-01 08:00:00", "updatedAt": "2026-12-01 08:00:00" }
  ]
}
```

- `settings.theme` is `"light"`, `"dark"` or `null` (the person never chose; import then leaves the setting absent so the app follows the system).
- `settings.monthStartDay` is a number 1 to 28 (stored as text in the database, written as a number).
- `note`, `emoji`, `categoryId`, `createdAt`, `updatedAt` may be `null`; everything else is required.
- Fields the importer does not know are ignored and never written (so a file from a slightly newer build of the same version still imports).
- The file never contains: `ownerKey`, `isAdopted`, `isReadOnly`, any `google*` setting, sheet names, account name or email, tokens, the database key, `sync_deletions`, `sync_configs`.

### 4.1 Validation rules (the validator is a pure function: text in, result out, no database)

1. At most 50 MB; valid UTF-8 JSON; the root is an object.
2. `app` equals `budgeting-ledger`; `formatVersion` is an integer: missing, below 1 or not an integer is `invalid-version`, above the current version is "made by a newer version".
3. The upgrade chain is applied; the rest is checked against the current shape.
4. `counts` is present and equals the array lengths.
5. `settings.monthStartDay` is an integer 1 to 28; `settings.theme` is `light`, `dark` or `null`.
6. Categories: `id` positive integer and unique; `name` a string that is not empty after trimming; `type` is `income` or `expense`; `emoji` is a string or `null`.
7. Budgets: `categoryId` refers to an exported category; unique per category; `amount` finite and not below 0.
8. Transactions: `id` positive integer and unique; `amount` finite and not below 0; `type` is `income` or `expense`; `categoryId` is `null` or refers to an exported category; `note` a string or `null`; `date` matches `YYYY-MM-DD` or a full ISO date-time with `Z` or an offset and is a real date; `createdAt` and `updatedAt` are strings or `null`. The file's own `exportedAt` is a real date-time and `appVersion` is text.
9. The result is either `{ ok: true, file, summary }` or `{ ok: false, reason, detail }` where `reason` is one of a fixed list (section 7.3) and `detail` names the first problem (record index and field), so a person or the owner can see what is wrong.

## 5. How it works

### 5.1 Code layout

| Piece | File | Contains |
|---|---|---|
| Format and validation | `utils/backupFormat.ts` | Types, `CURRENT_FORMAT_VERSION`, `validateBackup(text)`, the upgrade chain, `summarizeBackup(file)`, `serializeBackup(file)`. No database, no file access |
| SQL | `database/repositories/backupRepository.ts` | `readSnapshot()` (the own-rows queries of D3, in one read transaction) and `replaceAll(file)` (the import statements of 5.3). All SQL stays in repositories, as elsewhere |
| Orchestration | `services/backupService.ts` | `createBackup()` (snapshot to file object), `previewImport(text)`, `applyImport(file)`, the post-import checks |
| File access | `services/backupFiles.ts` | Thin wrapper over `expo-file-system`: `saveBackupFile(name, text)` and `pickBackupFile()`. Nothing else in the app imports `expo-file-system` for this. Small enough to test fully with a mocked module, so it has **no coverage exclusion** |
| Screen | `app/backup.tsx` (**(validate)** against artboards B1 to B4) | "Backup and restore" screen reached from a new row in Settings: states Ready, Saved, Checking the file, Rejected, Confirming, Restoring; the result of a restore is a message over the home screen. Test ids start with `backup-` |

The new route needs the typed-routes types regenerated (`expo customize` / dev server start); the Jest `structure` and tooling tests must stay green.

### 5.2 Export

1. `BEGIN` (a read transaction, so all tables are read at one moment even if a background task writes).
2. Read the own categories, the budgets for them, the own transactions, `monthStartDay` and `theme` (by key).
3. `COMMIT`.
4. Build the object with explicit keys in a fixed order, convert `monthStartDay` to a number, apply D7 ordering, serialise. Before anything is saved, the new text goes through the import validator. A file that could not be imported again is refused with the first problem, so nobody finds out on the day they need it. A missing or impossible month start day or theme in the database is written as the app's default.
5. Ask the person for a folder (`Directory.pickDirectoryAsync`, starting in Documents because Android refuses the storage root and Downloads, see 12.2), create the file (`createFile(name, 'application/json')`), write the text, then read it back and compare it with what was written; report success only if they match.
6. Show the "Saved" state: file name as reported by `file.name` (Android adds " (1)" when the name is taken; "Backup file" when it is an internal id, 12.3), the counts, the date, and the warning that the file holds the whole financial history unprotected and where to keep it.
7. The summary also states what was **not** included when it is more than zero: "N transactions from other people (Google Sheets) are not included." Nothing disappears silently. (See Q1.)

If the person cancels the folder picker, nothing is written and no error is shown. A cancel is recognised by the error **message**: the error code is shortened to something meaningless in release builds (12.2). Any other failure is shown. If writing fails (no space, folder gone) the person sees the reason and no partial file is left behind where the app can delete it (validate on the emulator).

### 5.3 Import

1. Ask for a file (`File.pickFileAsync`, any type, since Android providers report JSON as `application/json`, `text/plain` or `application/octet-stream` inconsistently; the content decides, not the type). Cancel: nothing happens. `pickFileAsync({...})` reports real errors as a cancel too (12.2), so the wrapper uses the form that rejects and recognises a cancel by its message.
2. Check the size (D9), read the **bytes** and decode them strictly as UTF-8 (`text()` would silently replace invalid bytes, 12.2; a byte-order mark is dropped), run `validateBackup`. If it fails, show the reason from 7.3 and stop. **Nothing in the database has been touched at this point.**
3. Show the preview: file date, counts, date range of the transactions, month start day, theme, and a plain sentence about what will be lost: "This replaces everything on this phone: N transactions, N categories, N budgets. Settings for Google Sheets stay as they are." Buttons: Cancel, Replace everything.
4. On confirmation: let the screen draw its "Restoring" state, then run `replaceAll` synchronously:
   1. `BEGIN IMMEDIATE` (takes the write lock at once; if a background sync holds it, or a transaction is already open on the same connection, fail with "the app is busy, try again" and change nothing).
   2. Delete from `budgets`, `transactions`, `categories`, `sync_deletions` (in that order, because of the foreign keys).
   3. `DELETE FROM sqlite_sequence WHERE name IN ('transactions','categories','budgets')`, so new rows continue after the highest imported id.
   4. Insert categories with their `id` (`ownerKey` NULL, `isAdopted` 0), then transactions with their `id` (`ownerKey` NULL, `isReadOnly` 0), then budgets.
   5. Set `monthStartDay`; set `theme` or delete the row when the file says `null`.
   6. `UPDATE sync_configs SET lastSync = NULL`.
   7. **Check before committing:** row counts equal `counts`; `PRAGMA foreign_key_check` returns nothing; `PRAGMA integrity_check` is not needed (the database is not corrupted by this, and it is slow).
   8. `COMMIT`. On **any** error before this point: `ROLLBACK` (guarded, so a failing rollback still reports the first error) and show the failure; the database is exactly as before.
5. After success the screen calls `reloadColorScheme()` (re-reads the stored theme and stores nothing), closes every screen above the first with `router.dismissAll()`, starts the home screen again with `router.replace('/')`, and shows "Restored: N transactions, N categories, N budgets."

Known existing behaviour, unchanged and pinned by a test: `initDatabase` seeds the five default categories when the `categories` table is empty at app start, so a backup with no categories restores as empty until the next app start, which seeds the defaults. Changing that is out of scope.

### 5.4 The new-phone and reset stories (what the person actually does)

- **Moving phones (old phone still works):** Export on the old phone, move the file (cable, Drive, email to self), Import on the new phone. Everything arrives as the person's own data, and the old phone's Sheets rows do not matter.
- **Same phone, something went wrong or before a risky change:** Export first; Import later restores that moment.
- **Old phone gone, history only in the Sheet (the owner's current situation):** those rows are on the new phone as read-only rows of another owner and are **not** exported (D3). See Q1.
- **Delete the file when done:** the screen says so. The file sits outside the encrypted database.

## 6. Interactions with what exists

- **Google Sheets stays as is** (PLAN: through the household release). Import clears the sync tombstones and `lastSync` only (D4). Because Sheets already has the old-key duplicates problem on a new install, the Sheets screen and its code are not changed by this phase.
- **Reset all data** in Settings is unchanged. A one-line text addition ("Export a backup first") is proposed under Q3; it is not required.
- **Developer "Load mock data"** is unchanged and still dev-only; `check:bundle` must stay green (no test or demo code in release bundles).
- **Test isolation:** nothing in this phase is run on the owner's phone by me. The owner's own export and restore (exit criterion) is theirs to run; I only use the emulator.

## 7. Messages

### 7.1 Warning on the export screen and the Saved state
"This file contains your whole financial history and is **not protected**. Anyone who gets it can read it. Keep it somewhere private, and delete it when you no longer need it."

### 7.2 Confirmation before import
"Replace everything on this phone with this backup? Now on this phone: N transactions, N categories, N budgets. In the backup (made on DATE): N transactions, N categories, N budgets. This cannot be undone. Your Google Sheets connection is not changed."

### 7.3 Rejection reasons (fixed list, each with a plain message and a test)

| reason | Message shown (detail is shown below it in small text) |
|---|---|
| `too-large` | This file is too large to be a backup. |
| `not-json` | This file is not a valid backup. It could not be read as data. |
| `not-a-backup` | This file is not a Budgeting Ledger backup. |
| `newer-version` | This backup was made by a newer version of the app. Update the app and try again. |
| `invalid-version` | This backup has an unknown format version. |
| `counts-mismatch` | This backup is incomplete or was changed: the numbers in it do not add up. |
| `invalid-data` | This backup contains data the app cannot accept. (detail: for example "transaction 14: amount") |
| `busy` | The app is busy. Try again in a moment. (from step 5.3.4.1) |
| `failed` | The restore failed and nothing was changed. (any unexpected database error) |

Every message ends with "Nothing on this phone was changed."

## 8. Test plan

Owner requirement (2026-12-26): thorough. Every item in PLAN.md's Phase 1 "Testing" list is mapped below. Nothing is excluded from coverage; the gate (90 lines, 90 branches) applies, and the target for these files is 100% of lines and of branches that can be reached.

### 8.1 Files

| File | Tests |
|---|---|
| `tests/utils/backupFormat.test.ts` | validator, upgrade chain, serialiser, summary (pure, fast, many cases) |
| `tests/database/repositories/backupRepository.test.ts` | own-rows queries (D3), `replaceAll`, rollback, counters, tombstones, `lastSync` |
| `tests/services/backupService.test.ts` | round trip, no-secrets, rejection with snapshot comparison, fault injection, random round trips, compatibility |
| `tests/services/backupFiles.test.ts` | the file wrapper against a mocked `expo-file-system`: save, read back, cancel, write error, read error, size limit |
| `tests/app/backup.test.tsx` | the screen: every state, double tap, cancel at each step, theme and navigation after import |
| `tests/support/fixtures/baseline.ts` | the baseline dataset of Phase 0 4.4 with hand-calculated totals (new, see 8.3) |
| `tests/support/fixtures/backup-v1.json` | a frozen version 1 file, written by hand and never regenerated, kept for ever |
| `tests/support/backupAssertions.ts` | `snapshotDb()` (every row of the three tables plus the two settings, sorted) and `expectSameData(a, b)` used by all of the above |

### 8.2 Required cases

**Round trip, exact.** On the baseline fixture, on the mock-data generator's output with a fixed random seed, and on the data shapes below: `export -> wipe -> import -> snapshot` equals the original snapshot (every column of every exported table, except `budgets.id`); the totals per category and period from `transactionService` equal the oracle numbers; `export` of the restored data is **byte for byte** the first export (the `exportedAt` field is supplied by a frozen clock).

**Random round trips.** A seeded generator (the seed is printed on failure) builds 300 random datasets with every shape in the matrix; each goes through the round trip. This is the cheap way to find the case nobody thought of.

**Data shapes (matrix, each at least once, many combined by the random test):** empty database; one category and nothing else; one transaction; 5,000 transactions; a category with no transactions; a transaction with no category; amounts 0, 0.01, 0.1 + 0.2 style floats, 1e9 and 12345678.99; income and expense mixes; names, notes and emoji with quotes, commas, newlines, tabs, backslashes, `\u0000`-free control characters, combining accents, emoji with skin tones and zero-width joiners, right-to-left text, 2,000-character notes; `date` values at `00:00:00.000Z`, `12:00` and `23:59:59.999Z` on the first and last day of a period, on 29 February and on 31 December and 1 January; the same data with month start days 1, 15 and 28; `createdAt` / `updatedAt` in both ISO and `YYYY-MM-DD HH:MM:SS` form and NULL; budgets on every expense category and on none; light, dark and no theme; foreign and adopted categories and read-only transactions mixed in (D3).

**The same suite runs in the three time zones** (default UTC, plus `npm run test:tz`: Los Angeles and Auckland). Nothing in the file or the import may depend on the zone; a test asserts the file text is identical in all three for the same data.

**What must not be in the file.** Seed the database with every Sheets setting key, a fake owner key, fake tokens in the SecureStore mock, a fake account name and email and a fake database key; then assert: the file contains none of those strings, none of the keys `ownerKey`, `isAdopted`, `isReadOnly`, `google`, `token`, `secret`, `email`, `sheet`, and the top-level keys and the keys of each record are exactly the list in section 4. A second test builds the file from a database holding a **new, unknown settings key** and shows it does not appear (whitelist proof).

**Own rows only (D3).** Foreign transactions are absent; foreign non-adopted categories with no own reference are absent; a foreign category that an own transaction or a budget points to is present as an ordinary category; adopted categories are present as ordinary; the count of excluded transactions reported to the screen is correct; after import no row has `ownerKey`, `isAdopted` 1 or `isReadOnly` 1.

**Rejection, no change (each of these, one test each, plus a snapshot comparison of the whole database after every one):** empty file; whitespace only; not JSON; JSON that is not an object (array, string, number, `null`); a different app's JSON; truncated file (cut at 10 places, including inside a string); `formatVersion` missing, 0, -1, 1.5, "1", 999; `counts` missing and wrong for each of the three arrays; arrays missing; a settings value out of range (`monthStartDay` 0, 29, 1.5, "1"); `theme` "blue"; a category with empty or blank name, wrong type, duplicate id, id 0 or negative or text; a budget for an unknown category, a duplicate budget, negative, `NaN` (written as `null`), a string amount; a transaction with a dangling category, a duplicate id, negative amount, wrong type, a date that is not a date (`2026-02-30`, `"yesterday"`, a number), a non-string note; a file over the size limit; a file with a UTF-8 byte-order mark (accepted) and one with invalid UTF-8 (rejected cleanly).

**All or nothing (fault injection).** The test counts the SQL statements `replaceAll` runs for a file, then, for **every** statement number N, runs the import again on a fresh copy of a populated database with the Nth statement made to throw, and asserts that the database snapshot is unchanged and the error is reported as `failed`. A second variant makes `COMMIT` itself throw. A third sends a file that passes the validator but violates a database rule (calling `replaceAll` directly with an amount below 0, which the `CHECK` rejects; and with a category pointing nowhere with foreign keys on): rollback, snapshot unchanged. The pre-commit checks have their own test where the counts or `foreign_key_check` are forced to disagree. A failing `ROLLBACK` still reports the first error.

**Replace semantics.** Import over a populated database leaves none of the old rows, no old tombstone (`sync_deletions` empty) and `lastSync` NULL; the Sheets settings, the owner key and the database key are byte-for-byte the same as before; after the import a new transaction and a new category get ids above the highest imported id and can be saved, edited and deleted through the normal services; budgets can be saved; a delete after an import writes a fresh tombstone.

**Compatibility.** `backup-v1.json` imports in every later version of the app and yields the totals written next to it. When the format version is raised, the upgrade function gets its own tests and a new frozen file is added; the old one stays.

**Interrupted use and robustness.** Cancelling the folder picker, the file picker or the confirmation changes nothing and shows no error; exporting twice in a row is safe; a write error and a read error show a message and change nothing; the Import button is disabled while an import runs and a second tap does nothing; a sync tombstone, a background-task write or a busy lock gives `busy` and no change; the exported file is read back and checked after writing.

**Screens.** Every state of 5.1 is rendered and checked for its text, buttons and test ids; the rejection messages of 7.3 each appear for the matching reason; after a successful import the theme in the provider is the restored one and the router went to the home screen (the router mock records it); the screen is absent on web.

**Coverage.** `npm run test:coverage` stays at or above the gate; the files of 5.1 are in scope with no exclusion; `check:bundle`, `check:e2e`, `licenses`, `tsc` and lint stay clean.

### 8.3 The baseline fixture
Phase 0 planned `tests/support/fixtures/baseline.ts` but it was never created. It is created here, as specified in `phase-0-testing.md` 4.4: the five seeded categories plus two income categories, budgets on three, about 40 transactions over four periods with times `00:00`, `12:00` and `23:59` on first and last days, and totals **calculated by hand** and written down with a comment on how each was reached, for month start days 1 and 15. It is the oracle for the round trip, and the same numbers are recorded in `FUNCTIONAL.md` (a Phase 0 baseline item that was still open).

### 8.4 Fault injection support
`tests/support/db.ts` gets one small addition: a way to make the Nth statement of the current test database throw, built on `jest.spyOn` of the connection wrapper (no change to production code). It is test code only and is not imported by anything under `app/`, `services/` or `database/`.

### 8.5 End to end (Maestro) and manual
- **Step 1.1 spike (on the emulator only):** find out whether Maestro can drive Android's system folder picker and file picker (the DocumentsUI app: "Use this folder", "Allow", select file by name). Maestro sees system UI through accessibility, so it is likely to work; the unknowns are the dialog texts on the emulator's Android version and stability.
- **It works (12.2), so this is the plan:** flow `.maestro/12-backup-restore.yaml`: add a known transaction and set month start day and theme, Export to the Documents folder (Android refuses Downloads, 12.2), Reset all data, check the data is gone, Import the file, assert the transaction, totals, month start day and theme are back. Runs in the `e2e` job; stable file name set by the flow's date is avoided by picking the only `budgeting-ledger-backup-*` file in a clean emulator.
- **Fallback, only if it turns out unreliable in CI:** the flow covers everything up to the pickers (screens, Export button present, Import button present, warning text) and the file hand-over becomes a written check in `MANUAL_TESTING.md`: export, see the file in the Files app, import it. The Jest side stays the same.
- **Manual check, owner, on their own phone (exit criterion):** export the real data; restore it on the emulator or a second install; compare the totals screen by screen (dashboard, history, reports, budgets, categories, settings); record the totals in this document's results section.

## 9. Risks

| Risk | Mitigation |
|---|---|
| The folder picker is awkward or behaves differently across Android versions or manufacturers | Spike in 1.1 on the emulator; fall back to `expo-sharing` (one extra MIT module) if needed; the file wrapper isolates the choice |
| A very large import blocks the JS thread for seconds | One transaction with prepared-style runs is fast for realistic sizes (thousands of rows, tens of ms to a second); show the "Restoring" state before starting; the 5,000-transaction test records the time and fails above a generous limit |
| A background sync holds a write lock during import | `BEGIN IMMEDIATE` and the `busy` message; tested |
| The owner's real data has a shape nobody tested | The random round-trip test, plus the manual exit criterion on real data |
| The file is left lying around unprotected | The warning text; the screen tells the person to delete it. Encryption is deliberately not added (owner) |
| The own-rows rule drops history that came through Sheets on a new phone | Q1; the Saved state reports the number of rows not included |
| A future schema change silently drops a new column from backups | The no-secrets test lists the exact keys of each record, so a new column makes a test fail until the format is updated on purpose; Phase 3 must raise the version |

## 10. Work breakdown

| Step | Content | Size |
|---|---|---|
| 1.0 | **Update all packages first (owner, 2026-12-26), before any backup code:** Expo-managed packages to the versions `npx expo install --check` / `--fix` names for the SDK in use; every other package to its latest version, one group at a time; lockfile committed; then the full verification: `npm test`, `npm run test:coverage`, `npm run test:tz`, `typecheck`, `lint`, `check:bundle`, `check:e2e`, `licenses` (new licences reviewed), a fresh prebuild and release APK, and the 11 Maestro flows on the emulator. Fix or pin whatever breaks, and record each package left behind with the reason. Its own branch and commits, separate from the backup work, so a regression is easy to place. All later versions in this document (for example `expo-file-system ~58.0.15`) mean "whatever Expo lists after this step" | M |
| 1.1 | Spike on the emulator: folder picker + `createFile` + `write`, file picker + `text()`, a Maestro attempt to drive both dialogs; confirm API names on the installed `expo-file-system`; decide folder picker vs adding `expo-sharing`; write the result in section 12 | S |
| 1.2 | `tests/support/fixtures/baseline.ts` with hand-calculated totals, `backupAssertions.ts`, the fault-injection helper; `backup-v1.json` hand-written | M |
| 1.3 | `utils/backupFormat.ts` and its tests (test first) | M |
| 1.4 | `backupRepository.ts` (`readSnapshot`, `replaceAll`) and its tests, including fault injection | M |
| 1.5 | `backupService.ts`, `backupFiles.ts` and their tests, including random round trips and the three time zones | M |
| 1.6 | `app/backup.tsx`, Settings entry, `ThemeProvider` hook-up after import, screen tests | M |
| 1.7 | Maestro flow or manual check, `MANUAL_TESTING.md`, `GOTCHAS.md` (new entries: import keeps ids and clears tombstones and `lastSync`; whitelist settings), `FUNCTIONAL.md` and `ARCHITECTURE.md` updates, `licenses` run | S |
| 1.8 | Owner's own export and restore, totals compared; results recorded here; then Phase 2 may start | owner |

Each step is its own commit on a branch from `main`, tests first for 1.3 to 1.5.

## 11. Questions for the owner

- **Q1 (important): history that came to the new phone through Google Sheets.** By the rule "only the user's own data", rows pulled from the Sheet are read-only rows of another owner, including your own old-phone transactions. An export from the new phone leaves them out, and says how many. **Recommendation: keep the rule as agreed and make sure the old phone's export exists before anything else is done to it.** If the old phone is gone, tell me how many such rows there are and whether they are all yours; the cleanest fix would then be a one-time, deliberate action ("these read-only rows are mine, make them mine") as part of the Sheets removal, not a special case in the backup. **Answered 2026-12-26: the export left out 0 rows, and nobody else used the shared Sheet. The rule stays as it is, and no such action is needed.**
- **Q2: export destination.** Recommended: folder picker (D1). If you prefer the system share sheet (send to Drive, email, other apps) say so; it needs `expo-sharing`.
- **Q3: "Export a backup first" hint** next to Reset all data. One line of text. Recommended yes.
- **Q4: manual walk.** Phase 0 left the `MANUAL_TESTING.md` walk and the baseline notes to you; this phase relies on the fixture totals in `FUNCTIONAL.md`. OK to fill those from the fixture I create in 1.2?

## 12. Results

### 12.1 Step 1.0: package update (2026-12-26, branch `phase-1-0-updates`)

**The Expo SDK did not move.** SDK 58 is the current release (59 exists only under the `next` tag), and no update needed a newer one.

**Updated**, one group per commit, with the full set of checks after each group:

| Group | Packages |
|---|---|
| Expo-managed (`npx expo install --fix`) | `expo` 58.1.0 → 58.1.5, `expo-auth-session` 58.0.20 → 58.0.21, `expo-background-task` 58.0.13 → 58.0.16, `expo-linking` 58.0.17 → 58.0.18, `expo-router` 58.0.33 → 58.1.2, `expo-secure-store` 58.0.3 → 58.0.4, `expo-splash-screen` 58.0.15 → 58.0.16, `expo-sqlite` 58.0.18 → 58.0.20, `expo-status-bar` 58.0.5 → 58.0.6, `expo-task-manager` 58.0.14 → 58.0.17, `react-native` 0.88.1 → 0.88.2 (with `@react-native/jest-preset`), `react-native-screens` 4.30.1 → 4.31.0, `react-native-worklets` 0.13.0 → 0.13.3, `expo-modules-core` 58.2.0 → 58.2.4, `jest-expo` 58.0.16 → 58.0.18 |
| Tooling | `js-yaml` 4.3.2 → 5.6.1, `eslint-import-resolver-typescript` 3.10.1 → 4.4.6, `prettier` 3.10.1 → 3.10.3, `@types/react` 19.3.3 → 19.3.4 |
| Test libraries | `@testing-library/react-native` 14.1.0 → 14.1.1, `test-renderer` 1.3.1 → 1.3.4 (`jest`, `better-sqlite3`, their types and `license-checker-rseidelsohn` were already the latest) |
| Runtime libraries outside Expo's list | none needed: `react-native-gifted-charts` 1.4.83 is the latest |
| Transitive (`npm update`, lockfile only) | 204 changed, among them the four with open Dependabot branches: `cross-spawn` 7.1.2, `semver` 7.8.6, `terser` 5.51.4, `ws` 7.5.16 / 8.23.4 |

**Held back, with the reason:**

| Package | Stays at | Latest | Reason |
|---|---|---|---|
| `react-native`, `@react-native/jest-preset` | 0.88.2 | 0.89.1 | The version SDK 58 names; the preset must match React Native |
| `react`, `react-dom` | 19.3.0 | 19.3.1 | The version SDK 58 names |
| `react-native-reanimated` | 4.7.1 | 4.9.0 | The version SDK 58 names |
| `react-native-worklets` | 0.13.3 | 0.15.0 | The version SDK 58 names |
| `react-native-gesture-handler` | 3.3.0 | 3.5.2 | The version SDK 58 names |
| `react-native-svg` | 15.16.0 | 15.16.2 | The version SDK 58 names |
| `react-native-web` | 0.21.4 | 0.22.0 | The version SDK 58 names |
| `@react-native-community/datetimepicker` | 9.2.1 | 9.3.1 | The version SDK 58 names |
| `@react-native-community/slider` | 5.2.1 | 5.2.3 | The version SDK 58 names |
| `typescript` | 6.0.3 (`~6.0.3`) | 7.1.2 | SDK 58 names `~6.0.3`, and typescript-eslint 8 refuses to load with TypeScript 7 (tried: "typescript-eslint does not support TS 7.0"; its peer range is `<6.1.0`) |
| `eslint` | 9.39.5 | 10.17.0 | `eslint-plugin-react` 7.37.5, part of `eslint-config-expo`, crashes on ESLint 10 (tried: `contextOrFilename.getFilename is not a function`). Note that npm marks ESLint 9 as no longer supported, so revisit when Expo's config moves |
| `uuid` (an `overrides` entry, not a dependency) | `^11.0.0` | 14.0.3 | Existing override, not touched |

**What broke, and what was found:**
1. **A test that failed at random, not caused by the update.** The first `test:tz` run, on the old packages, failed in both zones: `mockData.test.ts` grouped salaries by UTC month while the generator picks dates in local months. Simulated failure rate: 4.9% per run in Los Angeles, 10.1% in Auckland, 0% when grouped by local month. Fixed in the test, in its own commit.
2. `npx expo install --fix` exits with 1 because it cannot write to the dynamic `app.config.js`. It suggests adding the `expo-status-bar` plugin, which does nothing without options, so it was not added. All versions were installed; `npx expo install --check` is clean.
3. `expo-doctor`: 19 of 20 checks pass. The remaining one objects to `expo-modules-core` being installed directly; that is deliberate (`jest-expo` needs it, `phase-0-testing.md` section 13). **Update 2026-12-26:** no longer needed with `jest-expo` 58.0.18; removed, and all 20 checks pass.
4. **`check:e2e` accepts any test id that contains a hyphen** (found while testing `js-yaml` 5, and it was so before): `ToggleButtonGroup`'s id is `${testIDPrefix}-${option.value}`, which the check turns into "anything, hyphen, anything". Not changed here. To fix in step 1.7, otherwise a typo in a `backup-*` id would not be caught.
5. `npm audit`: 45 findings (1 critical, 9 high) after the Expo group, 41 (0 critical, 8 high) at the end. The rest come through `jest-expo` / `jsdom` (tests only), `react-native-svg` and `tar`; npm only offers downgrades of `jest-expo` and `react-native-svg` for the first two.
6. No new licence: `npm run licenses` passes with the same four exceptions.

**Checks before and after:**

| | Before | After |
|---|---|---|
| Jest | 997 tests, 38 suites | 997 tests, 38 suites |
| Lines / branches | 99.6% (1498/1504) / 96.7% (933/965) | the same |
| `test:tz` (Los Angeles, Auckland) | failed at random, see 1 | 997 passed in each |
| `typecheck`, `lint`, `check:bundle`, `check:e2e`, `licenses` | pass | pass |
| Fresh prebuild and release APK (x86_64) | not run | pass (4 min, 692 Gradle tasks, all executed) |
| Maestro flows on the emulator | not run | 11 of 11 passed on the first attempt (Android 14, API 34) |

This document's `expo-file-system ~58.0.15` now means `~58.0.18` (Expo's list after this step).

Still to come for step 1.0: the `ci` and `e2e` jobs on GitHub.

### 12.2 Step 1.1: spike on the file pickers (2026-12-26)

Run on the Android 14 emulator (API 34, the same version as CI) in a release build, with a throwaway screen that lived only in the local build copy. Nothing of it is in the repository.

**Decision: the folder picker stays (D1, Q2); `expo-sharing` is not needed.** Export, read-back, import, cancel and delete all work, and Maestro can drive both system dialogs.

| Question | Finding |
|---|---|
| API on `expo-file-system` 58.0.18 | `Directory.pickDirectoryAsync(initialUri?)`, `directory.createFile(name, mimeType)`, `File.pickFileAsync(...)`, `file.write(text)`, `file.text()`, `file.bytes()`, `file.size`, `file.delete()`. `write`, `text` and `bytes` return promises |
| Round trip | A file with Romanian letters, emoji with skin tone and joiner, quotes, a newline and Hebrew came back identical |
| **Where can one save?** | **Not in the storage root and not in Downloads:** Android disables "Use this folder" there ("Can't use this folder. To protect your privacy, choose another folder"). The picker opens in the root the first time, so the person would start at a dead end. Passing `content://com.android.externalstorage.documents/document/primary%3ADocuments` as `initialUri` opens it in Documents, where saving works |
| Consent | Android then asks "Allow budgeting-ledger to access files in Documents? This will let budgeting-ledger access current and future content stored in Documents". The library keeps this permission permanently and offers no way to give it back |
| Same file name twice | Android adds a number: `budgeting-ledger-backup-2026-12-26 (1).json`. Nothing is overwritten. The Saved state must show the name the file really got (`file.name`) |
| Cancelling | The folder picker rejects. `pickFileAsync({...})` returns `canceled: true`, but **also for every real error**, so a failure would look like a cancel. The form `pickFileAsync(undefined, '*/*')` rejects with the reason, but is marked deprecated |
| **Telling a cancel from an error** | The error `code` is useless in a release build: it was `ERR_VH1`, because it is made from a class name that R8 shortens. Only the message is stable ("The file picker was cancelled by the user") |
| Invalid UTF-8 | `text()` does not fail, it silently puts in replacement characters. `bytes()` with `new TextDecoder('utf-8', { fatal: true })` works on Hermes, throws on invalid bytes and drops a byte-order mark |
| Speed | 5.9 MB (60,000 records): 0.24 s to write and read back, 0.14 s to read twice |
| Deleting a partial file | `file.delete()` works on a file created through the picker |
| Picker memory | It reopens in the last folder used. Back goes up one folder at a time, so a cancel can take several presses |
| Maestro 2.13.0 | A flow that exports, imports and cancels an import passed 3 of 3 runs from a cleared picker (35 to 39 s each). The dialogs are found by their text ("USE THIS FOLDER", "ALLOW") and the file by its name |

**Changes made to this document because of it:** 5.2 step 5 and 5.3 steps 1 and 2 (start folder, real file name, strict decoding, how a cancel is recognised), 8.5 (the flow uses Documents, not Downloads, and there will be a flow instead of a manual check).

**Not covered:** other Android versions and manufacturers' own file apps, and saving straight to Google Drive (no account on the emulator). If the start folder is not understood, the picker opens wherever it likes and still works.

### 12.3 Steps 1.2 to 1.7 (2026-12-26, branch `phase-1-backup`)

**Where this document was wrong or incomplete.** Sections 2, 4.1, 5.1, 5.2 and 5.3 are corrected; the reasons:

| Was | Now | Why |
|---|---|---|
| The screen calls `setColorScheme` after a restore | `reloadColorScheme` | `setColorScheme` always stores a theme. A backup that says "follow the system" (`null`) would have come back as a fixed theme, so the restore would not have been exact |
| `router.replace('/')` | `router.dismissAll()`, then `router.replace('/')` | `replace` only swaps the top screen. The old Settings screen stayed underneath with the old month start day |
| A missing or impossible `formatVersion` is "not a backup" (4.1) | `invalid-version` | 4.1 contradicted the list of reasons in 7.3, which has a reason for exactly this |
| `exportedAt` and `appVersion` not checked | Checked | The preview shows the date |
| Export writes what it reads | Export also validates its own text | A file that cannot be imported is worse than an error message |
| Two repository functions | Also `getCurrent()` | The confirmation compares the file with **everything** on the phone, other people's rows included, because the import removes those too |
| `busy` only for a lock held by someone else | Also when a transaction is already open | SQLite reports it as another error, but it means the same to the person |
| Reading problems have no place in 7.3 | Shown as "The file could not be read" with the system's reason | They are not a verdict about the file |
| The name shown is `file.name` | "Backup file" when `file.name` has no extension | `expo-file-system` takes the name from the end of the file's address. For a file chosen in Downloads that is an internal id (`msf:1000000018`), found in the two-phone test below |

**Differences from the artboards B1 to B4:** no "Share the file again" button (there is no share sheet, D1), no list of "other messages you may see", and a rejected file shows the reason and the first problem, as 7.3 says, instead of counts of damaged records.

**Known limit, not fixed:** if a Google Sheets sync is running at the moment of a restore, it writes `lastSync` when it ends, and restored rows with an older `updatedAt` are not sent until they change. The phone's data is not affected. The fix belongs in the Sheets code, which stays untouched (see `GOTCHAS.md`).

**Results:**

| Check | Result |
|---|---|
| Jest | 1272 tests pass in UTC, Los Angeles and Auckland (997 before Phase 1) |
| Coverage | 99.66% of lines (1810/1816), 97.31% of branches (1159/1191); every new file (format, repository, service, file dialogs, screen) is at 100% of lines and branches, with no exclusions |
| Broken on purpose | 16 single faults were put into the new code one at a time. The tests caught 15; for the last (id counters not set back after a restore) a test was added and it catches it now |
| `typecheck`, `lint`, `check:bundle`, `check:e2e`, `licenses` | pass; no new licence |
| `check:e2e` | No longer accepts any id with a hyphen (12.1, finding 4): each prefix in use gives its own pattern, and an id that starts with a variable is an error. Four planted typos were all caught |
| Maestro | All 12 flows passed on an Android 14 emulator with a fresh release build. In the full run 11 of 12 passed; in `05-history` the app was gone right after its launch (the screenshot shows Android's home screen), and the flow passed when run again. This fits the launch race that pull request #23 describes and fixes; no system log was kept to prove it. The new flow `12-backup-restore` passed both times. In CI it runs in group 1 of the `flows` matrix in `pipeline.yml`, which was the shortest group |
| Two phones (emulators) | Source data written without app code (2,054 transactions, awkward text, amounts and dates) loaded on A, 3 more typed by hand, exported, restored on B over different data, exported again from B: no difference in any value, and the two files differ only in the export time. Totals on Reports match the hand-calculated ones; "Total Spent" there leaves out transactions without a category, on both phones. Rows of other people were not part of this test |

**Not covered by a machine:** a real phone and its own file app, Google Drive, other Android versions, and the owner's real data (step 1.8, see 12.4). The list is in `MANUAL_TESTING.md`.

### 12.4 Step 1.8: the owner's real data (2026-12-26)

The owner exported their real data from a preview build and restored it on another phone. As reported by the owner: the balance, income, expenses and budgets match on both phones, and the oldest transactions are there. The amounts are not recorded here, because this repository is public.

The export left out 0 rows of other people, so it holds everything that was on the phone (Q1).
