# Coverage exclusions

Rule (docs/v2/PLAN.md, Phase 0): all functional and logic code is covered at 90% lines and 90% branches. Boilerplate is excluded, with a reason. Logic is never excluded because it is hard to test: it gets a test, or is moved into a testable function after tests exist.

**How to read this file.** Every exclusion has one line here. The Jest configuration (`jest.config.js`, `collectCoverageFrom`) is the source of truth for what is measured; this file is the reason behind each entry. Any addition is reviewed in the pull request that adds it.

**Test used to decide.** A file is boilerplate only if it holds no logic of the app: no computation, no state, no events handled beyond passing them on, no data shaping, and at most a default-value fallback on a style or prop. Counted from the code (conditions, state hooks, effects, handlers) in step 0.4; files with any of these stay in scope.

Status values: **decided** (the owner decided it), **proposed** (made in step 0.4, the owner confirms by reviewing this file).

## 1. Excluded in `jest.config.js`

| Path | Reason | Status |
|---|---|---|
| `services/syncService.ts`, `services/categorySyncService.ts`, `services/googleSheetsUtils.ts`, `services/autoSyncService.ts`, `services/sync/**`, `app/sync-settings.tsx`, `app/oauthredirect.tsx` | All Google Sheets code. It is replaced by the household sync and a CSV export, so tests written for it would be thrown away. | decided (owner, 2026-11-29) |
| `components/ui/Card.tsx` | A `View` with the shared card style. No logic. | decided (owner, 2026-12-01) |
| `components/ui/AppInputLabel.tsx` | A `Text` with a fixed label style. No logic. | decided (owner, 2026-12-01) |
| `components/ui/AppSelectorField.tsx` | A `TouchableOpacity` with the shared input style, props passed through. No logic. | decided (owner, 2026-12-01) |
| `components/ui/AppTextInput.tsx` | A `TextInput` with the shared style; only a default placeholder and text colour from the theme. | decided (owner, 2026-12-01) |
| `components/ui/SummaryTile.tsx` | Two `Text` lines in a styled box; only a default colour. | decided (owner, 2026-12-01) |

## 2. Not measured because they are outside the in-scope folders

`collectCoverageFrom` lists only `services`, `database`, `utils`, `hooks`, `providers`, `components` and `app`. These are therefore not in the report, without needing an exclusion line:

| Path | Reason |
|---|---|
| `types/` | Type declarations only; nothing runs. |
| `constants/` | Constant tables (setting keys); nothing to branch on. |
| `theme/themes.ts`, `theme/styles.ts` | Colour and style objects; `useSharedStyles` only builds style objects from the theme. |
| `config/` | Android XML rules, not code. Their effect is checked by hand (docs/GOTCHAS.md, "Build / security config"). |
| `scripts/` | Build-time tooling (`check-bundle.js`, `test-timezones.js`), run by CI, not shipped. |
| `tests/` | The tests themselves. |
| `app.config.js`, `eslint.config.js`, `jest.config.js`, `expo-env.d.ts` | Build and tool configuration. |

## 3. Line-level ignores inside measured files

Each is a branch that cannot happen. A line-level ignore needs a comment in the code saying why.

| File | Branch | Why it cannot happen |
|---|---|---|
| `services/budgetService.ts` (`hasBudgets`) | `result?.count ?? 0` | `SELECT COUNT(*)` always returns one row. |
| `services/transactionService.ts` (`getSummaryForDateRange`) | the missing `else` after `income` and `expense` | The database `CHECK` allows only those two types. |
| `services/transactionService.ts` (`getDeletedRowsChangedSince`) | `toIsoDate(...) \|\| row.deletedAt` | `deletedAt` is `NOT NULL` and compared after a non-empty time, so `toIsoDate` never returns an empty string. |
| `database/repositories/transactionRepository.ts` (`getExpenseTotalForDateRange`) | `row?.total ?? 0` | `COALESCE(SUM(...), 0)` always returns one row. |
| `utils/monthUtils.ts` (`getMonthPeriods`) | the `else` of the overlap check | The loop variable always lies inside the requested range, so its period always overlaps it. |

## 4. Candidates from the plan that were decided

| Candidate | Decision | Reason |
|---|---|---|
| `database/mockData.ts` | **Kept in scope**, tested, 100% | It had tests written for the release-bundle change; it is also now left out of release builds. |
| `database/connection.ts` | **Kept in scope**, tested, 100% | Opening, key handling, the fallback and the web stub are logic. The encryption itself is checked by hand on a device. |
| `app/_layout.tsx` | **Kept in scope** | It holds logic: the database start-up, the failure screen, the ready gate and the app-state listener. Tested in step 0.6. |
| `components/ui/ProgressBar.tsx` | **Kept in scope** | It clamps the progress to 0 to 1: logic. |
| `components/ui/AnimatedBackdrop.tsx` | **Kept in scope** | It switches touch handling on `visible`; trivial but logic, and cheap to test. |
| `components/layout/MonthNavigator.tsx` | **Kept in scope** | Two buttons that call back; trivial, tested with the others. |
