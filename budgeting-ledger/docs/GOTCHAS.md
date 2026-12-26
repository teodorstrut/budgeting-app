# Gotchas

Non-obvious constraints, workarounds, and ordering dependencies that aren't visible from a function's signature or a casual read. Read the relevant section before touching that area — these are things a past change already got wrong once, or will silently misbehave if you "clean up" the workaround without knowing why it's there. For schema/API detail see [TECHNICAL.md](./TECHNICAL.md); for product behavior see [FUNCTIONAL.md](./FUNCTIONAL.md); for a per-screen manual test pass see [MANUAL_TESTING.md](./MANUAL_TESTING.md).

## Phones that had Google Sheets sync

- **`sync_configs` is the marker that the one-time clean-up still has to run** (`database/sheetsCleanup.ts`). It is dropped last, and only when the Google sign-in was really deleted. Never create a table with that name again, or the clean-up runs again.
- **The clean-up also drops the columns `ownerKey`, `isReadOnly` and `isAdopted`**, so an updated phone has the same tables as a new install. The index `idx_transactions_foreign_key` must go first: SQLite refuses to drop a column that an index uses. All database changes are one transaction. `tests/support/sheetsEraDb.ts` is a database from before the clean-up; use it when testing a migration.

## Database

- **Every date-range query must compare `substr(date, 1, 10)`, never the raw `date` column, against a `YYYY-MM-DD` string.** `date` is stored as a full ISO datetime, so a transaction on the *last day* of a period (`"...T23:59:00.000Z"`) sorts lexicographically **greater than** the plain end-date string and would be silently dropped. `getBudgetHealthData` did exactly this until 2026-11-29 (a budgeted category could show as unbudgeted); it now uses the `substr` form like the repository queries, and `tests/services/budgetService.test.ts` checks that Budget Health agrees with the summaries for random times of day.
- **The `budgets` table is dropped and recreated if a legacy `period` column is ever detected** (`createTables` in `database/schema.ts`), discarding existing rows. Intentional one-time cleanup for pre-existing installs; don't reuse "drop on detect" for a column whose data you actually want to keep.
- **Every new column must be added via the `PRAGMA table_info`-gated `ALTER TABLE ADD COLUMN` pattern** (`addColumn` in `database/schema.ts`), for new installs too, so that the columns are the same and in the same order on every phone — this runs on *every* app start, not just after an upgrade, and `ALTER TABLE ADD COLUMN` errors if the column already exists.
- **`DEFAULT CURRENT_TIMESTAMP` produces a non-ISO string** (`"YYYY-MM-DD HH:MM:SS"`, space-separated, no `Z`) that some JS engines can misinterpret as local time. Set the timestamp explicitly with `new Date().toISOString()`, as `transactionRepository.create`/`update` do, and expect both forms, or `NULL`, when reading `updatedAt`/`createdAt` of older rows.
- **`budgetRepository.upsert` is `INSERT OR REPLACE`**, which SQLite implements as delete+insert — a budget row's autoincrement `id` changes on every amount update even though `categoryId` doesn't (harmless today, nothing joins on `budgets.id`, but a trap if that changes). `budgetService.saveBudgets` runs `deleteAll()` and the inserts inside one `inTransaction` (since 2026-11-29), so a failure part-way leaves the old budgets untouched. Do not call it from inside another transaction: SQLite does not nest them.
- **A list of allowed values (`CHECK`) cannot be changed on an existing table.** SQLite has no command for it, and `CREATE TABLE IF NOT EXISTS` ignores a changed definition on phones that have the table. A new `status` or `role` in the household tables needs the table rebuilt. That is easy only while they are still empty, so before the first household exists.
- **When a version with changed tables reaches a phone, add the layout it replaced to `tests/support/oldDatabases.ts`.** The update is tested from every entry there, also interrupted at every step.

## Backup and restore

- **A restore keeps the ids of the file** (`database/repositories/backupRepository.ts`, `replaceAll`), so exporting again gives the same file.
- **Preferences are exported by name, never "everything except"** (`readSnapshot` reads `monthStartDay` and `theme`, and five named fields of the household). A new preference is not in the backup until it is added there, in `utils/backupFormat.ts` and in the format version, on purpose.
- **A new column on `categories`, `budgets` or `transactions` makes a test fail** (`tests/services/backupService.test.ts`, "covers every column"): decide if it belongs in the backup, and if so raise `CURRENT_FORMAT_VERSION`, add the upgrade step and a new frozen file next to `backup-v1.json` and `backup-v2.json` in `tests/support/fixtures/`. Never edit or regenerate a frozen file.
- **`BEGIN` stays outside the `try` that rolls back** (`database/transaction.ts`). If it fails because another transaction is open, a `ROLLBACK` would undo that other work.
- **After a restore the theme is reloaded with `reloadColorScheme`, not `setColorScheme`**, which would store a choice the person never made when the backup says "follow the system". The screen then calls `dismissAll()` before `replace('/')`: the Settings screen underneath still holds the old month start day.
- **Android's pickers** (`services/backupFiles.ts`): the storage root and Downloads cannot be chosen as a folder, hence the start in Documents; `File.pickFileAsync({...})` reports real errors as a cancel, hence the deprecated form; the error `code` is minified in release builds, so a cancel is recognised by its message; `file.text()` silently replaces invalid UTF-8, hence `bytes()` with a strict decoder.

## Household

- **Never import `services/household/` in a screen with a normal `import`.** Firebase and the encryption would then load at every start. Use `await import(...)`; `tests/structure.test.ts` fails otherwise.
- **Send one person's transactions one step after the other, never side by side.** Other phones remember the server time they have read up to, so a step that arrives late with an earlier time would never be seen.
- **Server times are kept as text with nine digits, never as a `Date`.** A `Date` cuts them to milliseconds, and transactions of the same millisecond would be skipped or read twice.
- **`disconnected` and `restored` are not the same.** The first person left the household, the second restored a backup and has to sign in again.
- **Two ways to talk to Firestore, one set of tests** (`transportContract.ts` and `actionsContract.ts` in `tests/services/household/`). A change in `firestoreTransport.ts`, `firestoreActions.ts` or in `tests/support/memoryTransport.ts` needs both runs: `npm test` and `npm run test:firestore`.
- **The progress changes only after the cloud has answered.** The household screen shows what `setupProgress` says, so a change before that removes the screen that would show the problem.
- **After a write to `household` outside these flows, call `householdChanges.notify()`.** Screens read it through a store (React Compiler), so otherwise they keep showing the old state.
- **A new key must be on the phone before the cloud hears of it, and is recognised with `isRightKey`.** The answer can get lost, and the key check looks different each time it is made.
- **Screen tests of the household need `scryptInOneGo`** (`tests/support/householdCrypto.ts`), or React warns about updates outside `act`.
- **`fetch` in Jest is Expo's stand-in and connects to nothing.** The tests against the Firestore emulator put Node's own back (`tests/firestore/setup.ts`).

## UI / Animation

- **`SpendingBarChart`'s remount `key` in `app/reports.tsx`** encodes year/month/`donutType`/`selectedCategoryId` specifically so `react-native-gifted-charts` fully remounts instead of rendering with stale data on a filter change.
- **`CalculatorKeypad`'s slide animation is gated behind a `hasLaidOut` ref** (`components/ui/CalculatorKeypad.tsx:44-45,61-62,167-179`) and skipped until the first `onLayout` measures the real sheet height; removing that gate causes a visible jump/flash on mount.
- **`manage-categories.tsx`'s modal is a `BottomSheetModal`, like every other sheet** — it shares `useAnimatedSheet`'s "has laid out" gate (no animation before the first layout, resting position follows the measured height while closed). `openModal()` now only sets `modalVisible(true)`. (This entry used to describe a manual `translateY`/`backdropOpacity` reset that no longer exists; confirmed by the screen tests in step 0.6.)
- **A closed bottom sheet is still mounted, so its focused text field keeps the keyboard open.** `manage-categories.tsx`'s `closeModal` therefore calls `Keyboard.dismiss()`. Without it the keyboard stayed up over the list after Save, and the list's `ScrollView` used the next tap only to dismiss it, so the first tap on Edit or on the back arrow did nothing (found by the end-to-end flows, step 0.7). Any new sheet with a text input needs the same on close.
- **`calcHeight` in `add.tsx`/`bill-splitter.tsx` lags one render behind the real keypad height** — it's reported asynchronously via `CalculatorKeypad`'s `onHeightChange` (fired from its own `onLayout`), so scroll-content padding uses a fallback until that first callback fires.
- **Three magic `setTimeout(..., 300)` calls** (`app/add.tsx:257`, `app/bill-splitter.tsx:116,135-138`, `app/budgets.tsx:72-75`) delay focusing an input / opening the calculator until *after* a modal's close animation finishes. They're tied to that modal's animation duration — changing a modal's timing elsewhere without updating these can make the calculator open underneath the still-closing modal, or the keyboard fail to appear.
- **`bill-splitter.tsx`'s `calculatorTarget: 'total' | number`** treats category index `0` as valid but falsy — all current checks correctly use `=== 'total'`/`!== 'total'`; a truthy-style check (`if (calculatorTarget)`) would misidentify the first split as the total.
- **`getMaxPercentageForIndex`** (`app/bill-splitter.tsx:85-101`) deliberately computes `Math.max(currentAmount, total - otherAmounts)` so the slider's max doesn't shrink mid-drag and clamp/jump the thumb as `splits` state updates on every tick.

## Theme

- **`ThemeProvider`'s initial color scheme is read via a synchronous `db.getFirstSync` call inside a lazy `useState` initializer** (`providers/ThemeProvider.tsx:13-20,48`). This only works because `app/_layout.tsx` gates all rendering on `dbReady`. Mount `ThemeProvider` before the DB is ready and `getStoredColorScheme` throws inside `requireDb()`, is silently swallowed by its `try/catch`, and the app falls back to the system color scheme with no visible error.
- **The system-scheme fallback defaults to `'dark'` for anything that isn't exactly `'light'`** (`providers/ThemeProvider.tsx:10-11`), including `null`/no-preference — not a symmetric light/dark default.
- **`theme/styles.ts` re-exports a legacy static `colors`/`shadows`/`gradients` frozen to the dark palette at module load**, alongside the real theme-reactive `useSharedStyles()` hook. All current screens correctly use `useSharedStyles()`; importing the static tokens directly would silently ignore the light/dark toggle.

## Date math (`utils/monthUtils.ts`)

- **`getCurrentMonthEnd` relies on JS `Date`'s day-index underflow** — `new Date(nextYear, nextMonth, monthStartDay - 1)` (`:57`): passing day `0` (when `monthStartDay` is 1) automatically yields the last day of the *previous* month. This is the entire mechanism for "day before the next period starts"; clamping the day argument to `>= 1` would break month-end specifically when `monthStartDay === 1`.
- **`getMonthPeriods` relies on the same overflow going the other direction** (`:88`, `new Date(py, pm - 1, pd + 1)`) to roll into the next calendar month.
- **All date-only strings here are built from local `getFullYear()/getMonth()/getDate()`, never UTC** (`toLocalDateString`, `:5-10`; `app/history.tsx:100-104` comments this explicitly). Introducing a UTC-based date-only string anywhere in this pipeline shifts the computed period boundary by a day for users west of UTC in the evening (or east of UTC near midnight).
- **`monthStartDay` must be a whole number from 1 to 28** (`setMonthStartDay` rejects `NaN`, fractions and anything outside the range since 2026-11-29; before that it only checked the range) (`services/settingsService.ts:41-50`) specifically so it always exists in every calendar month (including non-leap February) — the rollover math above depends on that guarantee; don't relax the cap without re-deriving it.

- **A date-only string (`YYYY-MM-DD`) must be read as a LOCAL date.** `new Date('2026-03-15')` is UTC midnight, which is the evening of the 14th west of UTC. `parseMaybeDate` and `formatRelativeDate` (`utils/formatting.ts`) handle this since 2026-11-29; use them, not `new Date(string)`, for anything that may be date-only.
- **Transactions are saved with `new Date().toISOString()` (a UTC timestamp), but every period filter compares `substr(date, 1, 10)`, the UTC calendar date.** Late in the evening (west of UTC) or just after midnight (east of UTC) a new transaction can land in the neighbouring day's, or even period's, summary. Not fixed, on purpose (owner decision 2026-11-29): household members in different time zones may see slightly different reports, which is acceptable.
- **Money in `app/bill-splitter.tsx` is added up in whole cents** (`toCents`), never as floats, and the last saved row absorbs a difference of up to 1 cent so the rows sum exactly to the total. Saving goes through `transactionService.addTransactions`, which is all-or-nothing.

## Build / security config

- **`withBackupRules` (`app.config.js:41-56`) is the only thing that actually writes the Android backup-exclusion XML content** — `expo-secure-store`'s own config plugin only sets the manifest attributes pointing at `config/android/*.xml`, it never writes their contents. If this plugin or those XML files are ever removed/renamed, the dangerous failure mode isn't a build error — it's the manifest pointing at rules that no longer exclude the SecureStore-held SQLCipher key from Android's auto-backup, silently undermining encryption-at-rest.
