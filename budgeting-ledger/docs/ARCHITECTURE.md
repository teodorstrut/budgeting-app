# Architecture

System-level map of the app. For schema/API detail see [TECHNICAL.md](./TECHNICAL.md); for what each screen does see [FUNCTIONAL.md](./FUNCTIONAL.md); for non-obvious constraints see [GOTCHAS.md](./GOTCHAS.md); for a manual verification checklist see [MANUAL_TESTING.md](./MANUAL_TESTING.md).

## What this is

A personal budgeting ledger — a React Native / Expo app (iOS + Android, with a degraded static-web build) that stores transactions, categories, and budgets in a local encrypted SQLite database. There is no backend server. The app makes no network requests of its own. (An optional Google Sheets sync existed until December 2026, see [DEVELOPMENT_HISTORY.md](./DEVELOPMENT_HISTORY.md).)

## Tech stack

| Layer | Technology | Version (`package.json`) |
|---|---|---|
| Framework | Expo | `~58.1.5` |
| Native runtime | React Native | `0.88.2` |
| UI runtime | React | `19.3.0` |
| Language | TypeScript (strict) | `~6.0.3` |
| Routing | Expo Router (file-based, Stack navigator only, no tabs) | `~58.1.2` |
| Local DB | `expo-sqlite`, synchronous API, SQLCipher-encrypted | `~58.0.20` |
| Secure storage | `expo-secure-store` (DB encryption key) | `~58.0.4` |
| Backup file dialogs | `expo-file-system` | `~58.0.18` |
| Crypto | `expo-crypto` (random key generation) | `~58.0.9` |
| Charts | `react-native-gifted-charts` | `^1.4.83` |
| Animation | `react-native-reanimated` + `react-native-worklets` | `4.7.1` / `0.13.3` |
| Icons | `@expo/vector-icons`, FontAweome only (project convention) | `^15.0.3` |
| Web build | `react-native-web` (static output, degraded/demo mode) | `^0.21.4` |
| State management | None — plain `useState`/`useContext` only. Redux/Zustand/Jotai/MobX are intentionally not used. | — |

Tests: Jest with real SQL on an in-memory database (`tests/`, 90/90 coverage gate) and Maestro flows on an Android emulator (`.maestro/`), both run by `.github/workflows/pipeline.yml`. The connection to Firestore and the security rules (`firebase/firestore.rules`) are tested on the local Firestore emulator: `npm run test:firestore`, needs Java 25. An update from the app as it was before Phase 3 is tested with `scripts/run-update-test.sh`. See [phase-0-testing.md](./v2/tech/phase-0-testing.md).

## Layered architecture

```
app/*.tsx                    Expo Router screens — routing + orchestration only, no business logic
   │  calls
   ▼
services/*.ts                Business logic: validation, aggregation
   │  calls
   ▼
database/repositories/*.ts   Raw parameterized SQL, one file per table
   │  calls
   ▼
database/connection.ts       Synchronous expo-sqlite handle (SQLCipher-encrypted)
```

Screens never call repositories directly — they always go through the service layer (the one exception is `settingsService.ts` and `providers/ThemeProvider.tsx`, which read/write the generic `settings` table directly since there's no dedicated repository for it).

There is no shared data cache/store. Each screen fetches its own data in a `useFocusEffect` and holds it in local `useState`; after a mutation, screens simply re-run their own fetch.

## Folder responsibilities

```
budgeting-ledger/
├── app/                     Expo Router routes — one file per screen (see FUNCTIONAL.md)
├── components/
│   ├── ui/                  Atomic/shared widgets (inputs, modals, calculator, cards, toggles)
│   ├── layout/               Header, NavBar, MonthNavigator, AddTransactionButton
│   ├── data/                 TransactionList, TransactionItem
│   ├── household/            Steps and views of the household screens, and the banner
│   └── charts/                DonutChart, SpendingBarChart
├── database/
│   ├── connection.ts         Async DB init → exports a synchronous db handle
│   ├── schema.ts              Table DDL, idempotent migrations, seed data, reset/reseed
│   ├── transaction.ts         inTransaction: several changes, all or nothing
│   ├── sheetsCleanup.ts       One-time clean-up on phones that had Google Sheets sync
│   └── repositories/          One raw-SQL file per table
├── services/                  Business logic layer — screens call these, never repositories
│   └── household/             The household: encryption, keys, sign-in, joining, roles. Transactions are not shared before Phase 5
├── firebase/                  Security rules of a household's Firebase project, and the emulator settings
├── providers/ThemeProvider.tsx   React Context for light/dark theme, persisted to the settings table
├── theme/                      themes.ts (design tokens) + styles.ts (useSharedStyles hook)
├── types/                      theme.ts — shared TS interfaces
├── constants/settings.ts       SETTING_KEYS constants
├── utils/                       formatting.ts, monthUtils.ts (billing-period math), confirmDialog.ts
├── config/android/              Hand-authored XML consumed by app.config.js's config plugins
├── docs/                        You are here — ARCHITECTURE/TECHNICAL/FUNCTIONAL/DEVELOPMENT_HISTORY/GOTCHAS/MANUAL_TESTING
├── mdfiles/app-description.md   Original informal product/tech brief (source material, not documentation)
├── assets/                       Icons, splash, store images
├── app.config.js                 Dynamic Expo config
├── eas.json, tsconfig.json, eslint.config.js
```

No native `android/`/`ios/` folders are currently checked in — the app runs on the Expo **managed** workflow (native projects are generated on demand via `expo prebuild`).

## App startup sequence

1. `app/_layout.tsx` (`RootLayout`) mounts, calls `SplashScreen.preventAutoHideAsync()`.
2. It dynamically imports and awaits `database/connection.ts`'s `initDbConnection()` — opens `budgeting.db` via `expo-sqlite`, generates/loads the SQLCipher key from `expo-secure-store`, applies `PRAGMA key`, then `PRAGMA foreign_keys = ON`.
3. It then awaits `database/schema.ts`'s `initDatabase()` — runs idempotent `CREATE TABLE IF NOT EXISTS` / `ALTER TABLE` migrations, then seeds default categories if the table is empty.
4. `database/sheetsCleanup.ts` removes what the former Google Sheets sync left behind, once per phone. A failure is logged and tried again on the next start; it never blocks the app.
5. Only then does `dbReady` flip to `true` and the splash screen hides; screens render behind a `GestureHandlerRootView` → `ThemeProvider` → themed `<Stack headerShown={false}>`.

On `Platform.OS === 'web'`, the DB handle is swapped for an in-memory no-op mock — the web build has no real persistence (demo mode only).

## Where backup fits in

Four pieces, each testable alone: `utils/backupFormat.ts` (file shape, validation, versions; pure), `database/repositories/backupRepository.ts` (reads everything, replaces everything in one transaction), `services/backupService.ts` (puts them together) and `services/backupFiles.ts` (system dialogs, the only user of `expo-file-system`). `app/backup.tsx` is the screen. The format is specified in [phase-1-backup.md](./v2/tech/phase-1-backup.md).

## Theming

`providers/ThemeProvider.tsx` exposes a `ThemeContext` (`useTheme()`) for light/dark mode, backed by `theme/themes.ts` design tokens and a `theme/styles.ts` `useSharedStyles()` hook. The current mode is persisted directly to the `settings` table. Screens must use `theme.colors.*` / `theme.spacing.*` / `theme.typography.*` — hardcoded hex values are a convention violation, except for semantic status colors not in the palette (e.g. `#ef4444` for "over budget").
