# Technical Reference

Implementation-level detail: schema, data access layer, component library, build config, security posture. For the high-level system map see [ARCHITECTURE.md](./ARCHITECTURE.md); for product behavior see [FUNCTIONAL.md](./FUNCTIONAL.md); for non-obvious constraints and workarounds see [GOTCHAS.md](./GOTCHAS.md); for a manual verification checklist see [MANUAL_TESTING.md](./MANUAL_TESTING.md).

## Database schema

Defined in `database/schema.ts` (`createTables()`), run on every app start — safe because every statement is idempotent (`CREATE TABLE IF NOT EXISTS`, or a `PRAGMA table_info` check before `ALTER TABLE ADD COLUMN`). There is no migration framework/versioning tool; migrations are hand-rolled.

| Table | Columns | Notes |
|---|---|---|
| `categories` | `id` PK autoincrement · `emoji` TEXT · `name` TEXT NOT NULL · `type` TEXT NOT NULL (`'income'\|'expense'`) · `remoteId` TEXT | `remoteId`: which shared category this is, empty = private; unique where set. Not used before Phase 4 |
| `transactions` | `id` PK autoincrement · `amount` REAL NOT NULL CHECK(≥0) · `type` TEXT NOT NULL CHECK IN ('income','expense') · `categoryId` INTEGER FK→`categories(id)` · `note` TEXT · `date` TEXT NOT NULL (ISO) · `createdAt`/`updatedAt` TEXT DEFAULT CURRENT_TIMESTAMP · `remoteId` TEXT | Indexes: `idx_transactions_date`, `idx_transactions_categoryId`, `idx_transactions_type`, `idx_transactions_remoteId` (unique, where set) |
| `budgets` | `id` PK autoincrement · `categoryId` INTEGER NOT NULL UNIQUE FK→`categories(id)` · `amount` REAL NOT NULL CHECK(≥0) | One budget per category, enforced by the UNIQUE constraint. Table is dropped and recreated if a legacy `period` column is detected. |
| `settings` | `id` PK · `key` TEXT UNIQUE NOT NULL · `value` TEXT | Generic key/value store — app settings: theme, month-start-day (`settingsService.ts`) |
| `household`, `household_members`, `household_categories`, `household_transactions`, `household_outbox`, `sync_cursors` | See [v2/SCHEMA.md](./v2/SCHEMA.md) section 2 | For sharing with a household. Always empty until Phase 4. The copies of other people's data have no foreign keys, on purpose |

**Phones that had Google Sheets sync** end up with the same tables as a new install. `database/sheetsCleanup.ts` removes, once: the tables `sync_configs` and `sync_deletions`, the columns `transactions.ownerKey`, `transactions.isReadOnly`, `categories.ownerKey` and `categories.isAdopted`, the settings `google*` and `categorySync*`, and the Google sign-in in `expo-secure-store`.

`seedData()` inserts 5 default expense categories (🍎 Groceries, 🏠 Rent, 💡 Utilities, 🍽️ Dining Out, 🚗 Transport) only if `categories` is empty. `resetAndReseed()` erases everything but the settings, all or nothing: rows in FK-safe order, `sqlite_sequence`, and the household on this phone. Screens call `resetService.resetAllData()`, which also deletes the household secrets.

Relationships: `transactions.categoryId → categories.id`, `budgets.categoryId → categories.id`; `PRAGMA foreign_keys = ON` enforces both. There is no `accounts`/`users` table.

## Data access layer

**Repositories** (`database/repositories/`, one file per table) hold raw parameterized SQL only, no validation, no business logic:

| Repository | Type | Notable methods |
|---|---|---|
| `transactionRepository.ts` | `Transaction` | `create`, `getAll`, `getByDateRange`, `getById`, `update`, `delete`, `getCategoryTotalsForDateRange(…, type?)`, `getExpenseTotalForDateRange(…, categoryId?, type?)`, `getNoteHistory(categoryId, type, excludeId?)` |
| `categoryRepository.ts` | `Category` | CRUD, `getAllSortedByUsage` |
| `budgetRepository.ts` | `Budget` | `upsert` (`INSERT OR REPLACE`), `getAll`, `getByCategory`, `delete`, `deleteAll` |
| `backupRepository.ts` | `BackupSnapshot` | `readSnapshot`, `getCurrent`, `replaceAll` (all or nothing; throws `DatabaseBusyError` when another transaction is open) |

`getExpenseTotalForDateRange` and `getCategoryTotalsForDateRange` both default their `type` param to `'expense'` but accept `'income'` too — despite the former's name, both are used to power expense *or* income aggregates (see Reports in [FUNCTIONAL.md](./FUNCTIONAL.md)).

**All or nothing:** `database/transaction.ts` has `inTransaction(work)`. Everything that must be saved together goes through it; nothing else writes `BEGIN`, `COMMIT` or `ROLLBACK`. It cannot be nested and throws `DatabaseBusyError` when another transaction is open.

**Services** (`services/`) sit above repositories and hold everything else — screens call these, never repositories directly:

| Service | Responsibility |
|---|---|
| `transactionService.ts` | `validateTransaction` (positive finite amount, valid type, valid ISO date, existing category); `addTransaction`/`updateTransaction`/`deleteTransaction`; `addTransactions` (several as one unit); month-aware summaries (`getCurrentMonthSummary`, `getMonthlySummaries`); reporting helpers (`getCategorySpendingForMonth(…, type?)`, `getSpendingEvolutionForPeriods(…, categoryId?, type?)`, `getTransactionsForCategory`); `getNoteHistory` (source of the note suggestions, ranked by `utils/noteSuggestions.ts`) |
| `budgetService.ts` | `getBudgetsWithCategories`, `saveBudgets` (delete-all + re-insert), `getBudgetHealthData` (a multi-table JOIN run directly via `db.getAllSync`, the one place a service bypasses the repository layer), `getAllCategoryBudgetData` |
| `settingsService.ts` | Generic get/set/number/boolean helpers over the `settings` table, plus the month start day |
| `backupService.ts` | `createBackup` (refuses to make a file it could not import), `previewImport`, `applyImport` (both refuse while the phone is in a household) |
| `resetService.ts` | `resetAllData`: the database (`resetAndReseed`), then the household secrets |
| `household/` | `encryption.ts` (AES-GCM), `keys.ts` (six words, key pairs, check code), `records.ts` (encrypted transactions and categories, checked when opened), `secrets.ts` (secure storage), `syncTransport.ts` (what the connection can do) with `firestoreTransport.ts`, `matchAfterRestore.ts`. On top of these since Phase 4: `connection.ts` (Firebase sign-in), `session.ts` (which household this phone has), and the actions of the screens, collected in `flows.ts`: `setupFlow`, `joinFlow`, `lookFlow` (what the cloud says when the app opens), `manageFlow`, `signInAgainFlow`, `longFlow` (reset, end, delete; they finish after a broken connection). `setupProgress.ts` and `unfinished.ts` keep in `settings` how far somebody got. Reach the parts that load Firebase or the encryption from a screen only with `import()`. Design in [phase-3-data-layer.md](./v2/tech/phase-3-data-layer.md). `householdActions.ts` lists what people do with a household (create, join, approve, remove, leave, reset, end), and `firestoreActions.ts` does it in Firestore. No screen uses them yet |
| `backupFiles.ts` | `saveBackupFile` (folder dialog, write, read back), `pickBackupFile` (file dialog, size limit, strict UTF-8) |

**Models** (TypeScript interfaces):

| Type | Defined in | Shape |
|---|---|---|
| `Transaction` | `database/repositories/transactionRepository.ts` | `{ id?, amount, type: 'income'\|'expense', categoryId?, note?, date, createdAt?, updatedAt? }` |
| `Category` | `database/repositories/categoryRepository.ts` | `{ id?, emoji?, name, type: 'income'\|'expense' }` |
| `Budget` | `database/repositories/budgetRepository.ts` | `{ id?, categoryId, amount }` |
| `Theme` | `types/theme.ts` | UI theming, unrelated to persisted data |

There is no `Account`/`User` model. The sign-in to a household belongs to that household's own Firebase project; see [phase-4-membership.md](./v2/tech/phase-4-membership.md).

## Component library

Check these before writing new UI — everything here already exists.

### `components/ui/`

| Component | Key props | Used in |
|---|---|---|
| `Card` | `children`, `style?` | Wraps most content sections |
| `EmptyState` | `title`, `subtitle?`, `icon?` | No-data states across all screens |
| `SummaryTile` | `title`, `value: string`, `color?` | `index.tsx` income/expense tiles |
| `ToggleButtonGroup<T>` | `options[]`, `selected`, `onSelect`, `activeColor`, `activeTextColor`, `inactiveTextColor`, `borderColor` | Income/expense toggles, dark/light toggle |
| `AppTextInput` | Extends `TextInputProps`, `containerStyle?` | All text inputs (forwardRef for `.focus()`) |
| `AppInputLabel` | `children`, `style?` | Labels above form fields |
| `AppSelectorField` | Extends `TouchableOpacityProps`, `children` | Tappable selector rows (category, date/time, amount) |
| `CalculatorKeypad` | `visible`, `initialValue`, `onConfirm`, `onDismiss`, `onHeightChange?` | Amount entry in `add.tsx`, `budgets.tsx`, `bill-splitter.tsx` |
| `CategoryPickerModal` | `visible`, `onClose`, `categories[]`, `onSelectCategory`, `selectedCategoryId?`, `title?`, `emptyMessage?`, `onManageCategories?`, `showAllOption?`, `onSelectAll?` | Category selection everywhere |
| `ProgressBar` | `progress` (0–1), `height?`, `color`, `trackColor`, `style?` | Budget health ratios |
| `BudgetHealthWidget` | `entries: BudgetHealthEntry[]` | `index.tsx` dashboard, links to `/budget-health` |
| `AnimatedBackdrop` | `opacity: Animated.Value`, `visible`, `onPress` | Shared by all modals and `CalculatorKeypad` |
| `MonthStartDayPicker` | — | `settings.tsx` |
| `TransactionDateTimeField` | — | `add.tsx`, `bill-splitter.tsx` |
| `NoteSuggestions` | `suggestions: string[]`, `onSelect`, `style?` (position) | `add.tsx`, floating dropdown under the note field |
| `SplitSlider` | — | `bill-splitter.tsx` step 2 |
| `CategoryTransactionsModal` | `visible`, `onClose`, `categoryId`, `categoryName`, `emoji`, `periodStart`, `periodEnd`, `type?: 'expense'\|'income'` (default `'expense'`, controls the +/- sign on the total) | `reports.tsx` category drilldown |

### `components/layout/`

| Component | Key props | Used in |
|---|---|---|
| `Header` | `title`, `showBackButton?`, `onBackPress?`, `rightIconName?`, `onRightPress?`, `titleColor?`, `containerStyle?`, `titleStyle?` | Screens without the bottom NavBar |
| `NavBar` | — (reads pathname via `usePathname`) | index, history, reports, budgets, budget-health |
| `MonthNavigator` | `label: string`, `onPrevious`, `onNext` | history.tsx, reports.tsx |
| `AddTransactionButton` | — | All screens that include NavBar |

### `components/data/`

| Component | Key props | Used in |
|---|---|---|
| `TransactionList` | `transactions[]`, `title?`, `onTransactionPress?`, `dateDisplayMode?` | index.tsx, history.tsx |
| `TransactionItem` | `transaction`, `categoryEmoji?`, `categoryName?`, `onPress?`, `dateDisplayMode?` | Rendered inside `TransactionList` and by history.tsx |

### `components/charts/`

| Component | Key props | Used in |
|---|---|---|
| `DonutChart` | `data: DonutSlice[]`, `totalLabel`, `totalValue`, `size?` | reports.tsx expense/income breakdown |
| `SpendingBarChart` | `data: BarDataPoint[]` | reports.tsx monthly trend |

## Code conventions

- **Navigation**: `router.push('/add')` / `router.push({ pathname: '/add', params: { editId: String(id) } })` to enter a screen; `router.back()` — never `router.replace()` — to return (replace destroys the previous stack frame's state, e.g. the currently-viewed month in History).
- **Screen refresh**: `useFocusEffect(useCallback(() => { loadData() }, [/* stable deps */]))`.
- **Billing periods are not calendar months** — always derive boundaries from `utils/monthUtils.ts` using `settingsService.getMonthStartDay()` (synchronous — safe inside `useState` lazy initializers), never `new Date()` directly. Screens with navigable months (`history.tsx`, `reports.tsx`) hold `anchorMonth: Date` state and a `hasManuallyNavigated` ref so a `useFocusEffect` re-alignment doesn't override a user who already navigated away.
- **Theming**: `const { theme } = useTheme(); const shared = useSharedStyles();` — always `theme.colors.*`/`theme.spacing.*`/`theme.typography.*`, never a hardcoded hex value (exception: semantic status colors outside the palette, e.g. `#ef4444` for over-budget).
- **Modals**: 280ms `Animated.parallel` slide-up (`translateY` 600→0) + backdrop fade (opacity 0→0.5), paired with `<AnimatedBackdrop>`.
- **Destructive actions** go through `utils/confirmDialog.ts` before executing.
- **Formatting**: `utils/formatting.ts` — `formatAmount(value, type)`, `formatRelativeDate(iso)`, `formatTime(iso)`.
- **Settings access**: DB-backed settings are synchronous (`settingsService.getMonthStartDay()`, `setSetting()`); secrets are async via SecureStore.
- **Icons**: FontAwesome via `@expo/vector-icons` only — no other icon library.
- **State**: `useState`/`useContext` only — no Redux/Zustand/Jotai/MobX.
- **Repositories are never called from screens** — always go through a service.

## Build & config

- **`app.config.js`** (dynamic config): app id `com.teodorstrut.budgetingledger`, scheme `budgetingledger`, `newArchEnabled: true`, Android `edgeToEdgeEnabled`, typed routes + React Compiler experiments. Needs no secrets and no environment variables. Plugins: `expo-router`, datetimepicker, `expo-splash-screen`, `["expo-sqlite", { useSQLCipher: true }]`, `expo-secure-store`, plus two custom config plugins that run during `expo prebuild`:
  - `withBackupRules` — writes `secure_store_backup_rules.xml` (Android 6–11) and `secure_store_data_extraction_rules.xml` (Android 12+), excluding SecureStore keys and `budgeting.db` from OS backups.
  - `withNetworkSecurityConfig` — writes `network_security_config.xml`, blocking cleartext HTTP and restricting TLS trust to the system CA bundle.
  - Both XML templates live in `config/android/`.
- **`eas.json`** — EAS Build profiles: `development` (dev client, internal), `preview` (internal), `production` (autoIncrement); CLI version gate `>=18.5.0`.
- **`tsconfig.json`** — extends `expo/tsconfig.base`, `strict: true`, path alias `@/*` → project root.
- **`eslint.config.js`** — flat config extending `eslint-config-expo/flat`, ignores `dist/*`.
- No `babel.config.js`/`metro.config.js` — Expo defaults only.
- No native `android/`/`ios/` directories are checked in — managed workflow; run `expo prebuild` to generate them.
- Tests and CI: see [ARCHITECTURE.md](./ARCHITECTURE.md#tech-stack).

## Security posture

Current-state summary (condensed from a prior standalone audit; re-verify claims against source before relying on them for anything security-critical):

- **Local storage**: SQLite encrypted at rest via SQLCipher (`useSQLCipher: true`). A 256-bit key is generated on first launch (`expo-crypto`) and stored in `expo-secure-store`, applied via `PRAGMA key` on every connection open. **Caveat**: this only takes effect in a native build produced via `expo prebuild` — running in Expo Go, the PRAGMA silently no-ops and the DB is unencrypted.
- **Network**: the app makes no requests of its own; `network_security_config.xml` blocks cleartext traffic and restricts TLS trust to the system CA bundle (mitigates rogue/MDM CA interception; not full certificate pinning).
- **Input handling**: `validateTransaction` enforces positive finite amounts, valid type/date, existing category.
- **Backups**: Android backup/data-extraction rules exclude SecureStore keys and `budgeting.db` from OS-level backup.
- **Known gaps** (as of the last review): no rooted/jailbroken device detection, no app-level PIN/biometric lock, no `FLAG_SECURE` (screenshots/app-switcher can expose data), no automated tests, no CI pipeline, no formal dependency CVE review process beyond Dependabot + manual `npm audit`.

For the vulnerability-disclosure process (what's in/out of scope for external reports), see the repo-root [SECURITY.md](../../SECURITY.md).
