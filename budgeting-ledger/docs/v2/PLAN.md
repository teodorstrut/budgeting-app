# v2: household sharing. Functional decisions and phased plan

Status: draft 0.1, 2026-11-29. Written from the design discussion with the product owner. Nothing in the app has been changed yet.

Related:
- Screen mockups (private design canvas): https://claude.ai/artifact/9N7qqM7tLCUsqoprYZZjwC
- Data schema and what changes: [SCHEMA.md](./SCHEMA.md)
- Per-phase technical analysis: one document per phase in `docs/v2/tech/`, written before that phase starts (listed in each phase below).

## 1. Goal

Let a household (for example Bob and Alice, a family of four, or flatmates in a dorm) see one shared budget: the same categories, the same monthly caps, and how close everyone together is to each cap. Each person's own transactions stay on their own phone. The developer never stores or sees anyone's data.

## 2. Functional decisions

Marked **decided** unless noted. Items marked *assumed* were proposed and not contradicted; confirm them in the matching phase.

### 2.1 Backend and accounts
- Each household runs on its own free Firebase project (Firestore, Spark plan). Firebase holds the data and the security rules only.
- Sign-in is email and password. Google sign-in was investigated and rejected, because it would tie every household to the developer's own Google OAuth client.
- Sign-up has one extra field, "Your name", shown to the household next to the person's transactions. The email is the fallback when no name is set.
- Identity is the member's Firebase account, so it survives a reinstall or a new phone.
- Local SQLite stays the source of truth for the person's own data. The cloud is a shared mirror.
- Everything a person types is end-to-end encrypted on the phone with a shared six-word household key. Cloud fields that rules or queries need (timestamps, delete flag, roles) are plain text.
- Currency: none. One universal currency, no currency handling.

### 2.2 Roles
- **Owner:** the person who created the household. Approves and removes members, can reset the key, and is always allowed to manage categories.
- **Manager:** a member the owner has given the right to manage the household's categories, budgets and month start day. One checkbox per member. No other power.
- **Member:** everyone else.
- Only the owner changes roles. The owner has a "Manager rights" screen, reachable from the household screen and from Manage categories.
- Firebase project ownership cannot be delegated in the app. It stays with whoever created the project.

### 2.3 Household categories and budgets
- One household-wide list of categories, each with emoji, name, type (income or expense) and, for expenses, a monthly budget.
- Written only by the owner and managers. Everyone else sees it read-only.
- The form is one screen used for adding and editing. The row menu offers **Edit** and **Delete** only. There is no archive and no merge. A category can be linked and relinked at any time.
- Deleting a household category removes it for everyone. On every phone it becomes an ordinary private category with its last name, emoji and budget. Each person keeps their own transactions. Each phone withdraws its shared transactions for it, and other people's transactions in it disappear from the phone.
- A single month start day (1 to 28) applies to the whole household. It is set by the owner or a manager and copied to each member's phone when they join and whenever it changes. Nothing is lost when it changes, because periods are computed when a screen loads. A person who leaves keeps the household's value and can change it again.

### 2.4 Linking local categories to household categories
- A local category is either **linked** to one household category, or **private**. At most one local category per household category.
- A private category is not shared, not backed up to the cloud, and not shown in the budget. This is final for the first release.
- For a linked category, the household's name, emoji, type and budget overwrite the local ones, on linking and on every later pull. Members cannot edit them. Local transactions stay attached.
- Linking happens in two places: a guided matching screen right after joining, and later in Manage categories.
- Matching suggestion: the same emoji and the same name, ignoring case. Household categories with no match are added to the phone as new categories by default, or linked to one of the person's own categories if they choose.
- Combining two local categories into one linked category goes through the existing merge first.
- Linking copies that category's past transactions, encrypted, to the household's cloud, and other members can see them. The preview says so. Notes are shared with the transactions.
- Unlinking keeps the latest name, emoji and budget as a private category, withdraws the person's shared transactions from the cloud, and stops showing other people's transactions in it on that phone. People who already synced them have seen them. There is no restore of earlier values.
- Relinking to another household category rewrites the category on the person's shared transactions and releases the old link.
- Seeded default categories on a new phone are left as they are and edited by hand.

### 2.5 Transactions
- Adding a transaction is unchanged. There is no Private or Shared label on the add screen. Sharing follows from whether the category is linked.
- A transaction in a linked category is uploaded when it is added or changed, and withdrawn when it is deleted, moved to an unlinked category, or its category is unlinked.
- Other members' transactions are stored in their own table, never in the person's own table, and shown with the author's name (email as fallback).
- Views are **Mine** (everything of mine, shared or private) and **Household** (linked categories, everyone's transactions).
- The household budget for a category is compared with everyone's spending in it for the period.

### 2.6 Sync
- Push when something changes (debounced), pull when the app opens, plus manual refresh. This replaces the once-a-day sync. Free quotas are not a concern at this volume.
- Per-member pull by server timestamp. Categories and members are read in full on every sync.
- Deleted transactions are tombstones kept for 90 days. A phone that has been away longer re-reads that member's collection in full.
- One banner covers sync problems (offline, household unreachable, wrong key).

### 2.7 Members leaving or removed
- Their linked categories on their own phone become private. Other members' transactions are deleted from their phone and nothing of the household's stays there.
- The people who remain keep their past transactions, so past months stay accurate. *Assumed:* the leaver's transactions stay in the cloud, so someone who joins later sees them too.
- A removed member cannot read or write anything new. A removed or demoted manager only loses edit rights, and a demoted manager keeps their links.
- Anyone who left must send a new request to join again.

### 2.8 Household key
- The key is created on the owner's phone during setup and shared in person through the invite code.
- There is no re-encryption. If the key is lost, the owner resets it. This deletes everything shared in the cloud, creates a new key, and the owner shares categories again. Members join again with the new key and link their categories again. Every household category becomes private on each phone.
- The reset sits behind a two-step warning: first a full explanation of what is lost, then the owner must type RESET. Each phone keeps its own transactions; only data that exists only in the cloud, such as a lost phone's transactions, is gone for good.

### 2.9 Not in scope
- Google Sheets migration. The Sheets sync stays until removed, then a CSV export replaces it as a separate follow-up.
- Google sign-in, currency handling, archiving or merging household categories, private-transaction cloud backup, per-person budgets.
- Documentation of the finished feature is written after the app is built (Phase 7).

## 3. Screens (mockups)

| Mockup | Screens | Built in |
|---|---|---|
| Owner setup | Share your budget, Before you start, Connect project, Create owner account, Save household key, Invite, Choose categories to share, Household (approve a member, Manager rights, Reset key) | Phases 3 and 4 |
| Member joins | Join with code, Create account, Verify email, Waiting for approval, You're in, Match your categories, No-match sheet | Phases 3 and 4 |
| Signing in again | Sign in, Reset password, New phone key entry, Error messages | Phase 3 |
| Member category settings | Manage categories (linked), Link a private category, Unlink a category | Phase 4 |
| Owner category management | Manage categories (owner), Row menu, Edit category form, Delete category, Manager rights | Phase 4 |
| Reset key | First warning, Final confirmation | Phase 3 |

Not drawn yet: the sync problem banner, the empty states (no household categories shared yet, nothing linked yet, no other members' transactions yet, with the places they appear), a Household view of History and Dashboard with author names, the removed-from-household notice.

## 4. Phases

Rule for every phase: all automated tests from Phase 0 stay green, coverage of the in-scope code stays at or above 90% line and 90% branch (new household code included), every new library passes the licence check, and no code change that alters existing behaviour is merged while they are red.

**Test isolation (applies to every phase, including Phase 7 releases):** all testing runs on test-only environments (the developer's machine, GitHub Actions runners, the CI Android emulator, and from Phase 1 the Firebase emulators). No test is ever run on a user's device. No testing library, test helper, test file or end-to-end flow is bundled into any build that leaves CI, `preview` builds included. This is enforced, not assumed: a lint rule forbids app code from importing testing libraries or `tests/`; all tests live under `tests/`, never in `app/` (expo-router would bundle them as routes); `npm run check:bundle` exports the Android bundle and fails if any test-only module is in it; the end-to-end build exists only inside the CI run, is never uploaded as a release artefact and is never installed anywhere but the CI emulator. Test-only behaviour switches in app code (a flag that loads test data, a hidden screen) are not allowed. Details: `docs/v2/tech/phase-0-testing.md` section 3.2.

### Phase 0: safety net and baseline (before any feature code)
Goal: be able to prove that what works today still works.

Scope:
- **Unit and integration tests** with Jest (`jest-expo`) and React Native Testing Library. A test SQLite adapter backed by `better-sqlite3` lets repository and service tests run real SQL in memory. To be validated in the technical analysis.
- **Characterisation tests of today's behaviour**, with the known edge cases from `docs/GOTCHAS.md` as test cases:
  - period maths and the month start day (including day 1 and days above 15);
  - transaction validation, summaries and budget health (including a transaction on the last day of a period);
  - category and budget repositories;
  - schema creation, seeding and migration from an older database file;
- **Coverage gate:** all functional and logic code must be covered, with at least **90% line coverage and 90% branch coverage**, measured by Jest and enforced as thresholds in the Jest configuration, so the CI check fails below them. Maestro flows do not count toward the numbers.
  - In scope: `services/`, `database/repositories/`, `database/schema.ts`, `utils/`, `hooks/`, and the logic inside screens and components (calculator keypad, pickers, chart data shaping, filters and toggles).
  - **Boilerplate is investigated, detected and excluded.** In the technical analysis, run coverage once on the unchanged code, list every file or branch below the thresholds, and classify each as logic (write tests) or boilerplate (exclude, with a written reason). Candidates from a first look at the repository, to be confirmed by that run: type-only files (`types/`), constants (`constants/settings.ts`), theme and style objects (`theme/`), development seed data (`database/mockData.ts`), build and router wiring (`app.config.js`, `config/`, `expo-env.d.ts`, `scripts/`, `app/_layout.tsx`), all Google Sheets code, which is excluded as a whole because it will be removed (`services/syncService.ts`, `categorySyncService.ts`, `googleSheetsUtils.ts`, `services/sync/`, `autoSyncService.ts`, `app/sync-settings.tsx`, `app/oauthredirect.tsx`), and presentational components without logic (for example `Card`, `AppInputLabel`, `AppTextInput`, `AppSelectorField`, `EmptyState`, `SummaryTile`). `database/connection.ts` is mixed: the native-only parts (SQLCipher key, the web stub) need a decision.
  - Rules: every exclusion is a glob in the Jest configuration and has a one-line reason in `docs/v2/tech/coverage-exclusions.md`. Line-level ignore comments are allowed only for defensive branches that cannot happen, each with a reason. Logic is never excluded because it is hard to test. It is moved into a testable function or hook instead.
- **End-to-end flows** with Maestro against an Android build: first launch and seeded categories; add, edit and delete a transaction; set a budget and see the health colour; History search and period navigation; Reports toggle and drilldown; Bill Splitter; Manage Categories; changing the month start day.
- **CI, two required checks (GitHub Actions):**
  - Every pull request into `main`: lint, type check and the Jest suite. Fast, and a required check.
  - Every pull request into `main`: the Maestro end-to-end flows on an Android emulator (build the app, boot the emulator, run the flows), also a required check. There is no nightly run. A new push to the same pull request cancels the run in progress. iOS is not covered, because macOS runners cost far more. Whether to build on the runner or with EAS builds, and what to cache to shorten the build, is decided in the technical analysis.
- **Licence policy:** every library, in the app and in the tooling, must be free and permissively licensed. Allowed: MIT, ISC, BSD-2-Clause, BSD-3-Clause, 0BSD, Apache-2.0, and data or public-domain licences (CC0, Unlicense, BlueOak, CC-BY for data only). Not allowed: GPL, LGPL, AGPL, SSPL, commercial, or unknown licences. A CI check (the `ci` check) fails on any dependency outside the allow-list, so a new library cannot slip in. Details and the current findings are in the technical analysis.
- **Baseline documentation:** verify `docs/FUNCTIONAL.md` and `docs/MANUAL_TESTING.md` against the current app, add what changed since 2026-07-18, and record known fixture data with expected totals. A baseline summary is in Appendix A.
- Tag the repository `v1-baseline`.

Exit criteria: suite green on a clean checkout and in CI; line and branch coverage of the in-scope code at or above 90% each, with the exclusion list reviewed; every item in `docs/GOTCHAS.md` is either covered by a test or listed as not testable; the end-to-end workflow has run green in CI on an emulator for a pull request into `main`, so the end-to-end check is a Phase 0 deliverable and not something added later; both CI checks are set as required in the repository's branch protection; the baseline tag exists. No pull request merges while either check is red.

Technical analysis: `docs/v2/tech/phase-0-testing.md`.

### Phase 1: Firebase feasibility spike
Goal: decide whether the chosen design works on this app's stack, before anything is built on it.

Scope (throwaway branch):
- Add the Firebase JS SDK and check `initializeAuth` with persistence on Expo 58 and React Native 0.88, which is a known problem area. Choose the full SDK or the lite one for Firestore.
- Email and password sign-up, sign-in, sign-out and token refresh, with the project settings entered at runtime (no rebuild).
- A round trip of encrypted data: key derivation from six words, AES-GCM with a maintained pure-JS library, random values from `expo-crypto`.
- A first version of the security rules, tested without a device using the Firebase emulator and `@firebase/rules-unit-testing`: owner and manager rights, own-uid writes only, no self-promotion, removed member locked out.
- Measure startup and bundle impact on a development build.

Exit criteria: go or no-go note, the SDK variant chosen, a rules draft that passes its tests, and a list of anything that changes the design.

Technical analysis: `docs/v2/tech/phase-1-spike.md`.

### Phase 2: local data layer
Goal: the new schema and the building blocks, with no visible change.

Scope:
- Additive migration from [SCHEMA.md](./SCHEMA.md): new columns, new tables, indexes.
- Repositories and services for household, members, household categories, remote transactions, cursors.
- The crypto module and a `SyncTransport` abstraction with a Firestore implementation and an in-memory fake used by tests.
- Settings keys and secure storage wrappers for the key and the session.

Exit criteria: a v1 database file opens and keeps all data; Phase 0 suite green; new modules covered by tests.

Technical analysis: `docs/v2/tech/phase-2-data-layer.md`.

### Phase 3: connecting, joining, roles
Goal: a household exists and people are in it.

Scope: owner setup (project settings, account, key generation and storage, invite code, rules guide), join request and approval, roles, sign-in and new-phone key entry, removing a member, leaving, key reset with the two-step warning, the "Your name" field, the household screen with Manager rights.

Exit criteria: two phones can create and join a household; a removed member is locked out; reset works; rules tests cover every role path.

Technical analysis: `docs/v2/tech/phase-3-membership.md`.

### Phase 4: household categories, budgets, linking
Goal: the shared list exists and every phone is linked to it.

Scope: choose categories to share (owner), household category form and delete, row menu, manager rights, the month start day as a household value, the matching screen and its no-match sheet, link, unlink and relink, Manage categories for members and owners, propagation of deletions, "remote wins" overwrite.

Exit criteria: owner edits reach another phone; deleting a household category turns it private everywhere; linking never loses a transaction; household month start day is applied.

Technical analysis: `docs/v2/tech/phase-4-categories-linking.md`.

### Phase 5: transaction sync
Goal: shared spending flows both ways.

Scope: push on change with debouncing; withdraw on delete, recategorise and unlink; backfill when linking, in chunks; pull by member and cursor; tombstones, retention and full re-read; the `remote_transactions` cache; what leaves and what stays when a member leaves; one banner for sync problems; retry with back-off.

Exit criteria: two-phone scenarios (add, edit, delete, link, unlink, remove) converge; going offline and back works; free-quota use measured.

Technical analysis: `docs/v2/tech/phase-5-transaction-sync.md`.

### Phase 6: budgets and screens
Goal: the people-facing result you described: Bob and Alice see how close they are to the cap.

Scope: Mine and Household views on Dashboard, History and Reports; budget health and reports counting everyone's spending in linked categories; author names; empty states; sync banner; per-member breakdown on household budgets; removal of "From Other Users".

Exit criteria: household totals match a hand-calculated fixture; private categories never appear in the household budget; Phase 0 results unchanged for a user with no household.

Technical analysis: `docs/v2/tech/phase-6-budget-screens.md`.

### Phase 7: hardening, release and documentation
Scope: end-to-end test of the household in CI against the Firebase emulators (Auth and Firestore), with one emulator running the app and a scripted second member acting as the partner; a final run on two real devices; a security review, rules finalised and republished in the owner guide with screenshots, upgrade test from a real v1 install, performance check, the complete documentation (functional, technical, gotchas, manual testing, owner guide), and a third-party notices file generated from the dependency tree plus an open-source licences screen in the app, so that the copyright and licence notices of the bundled libraries (MIT, BSD and Apache-2.0 all require them) ship with the app.

Follow-up, separate: remove Google Sheets sync and the legacy columns, add the CSV export.

Technical analysis: `docs/v2/tech/phase-7-release.md`.

## 5. Open items

Needing a decision or a drawing, to be settled in the matching technical analysis:
- The sync problem banner, empty states, Household view of History and Dashboard, and the removed-from-household notice are not drawn.
- Where the Firebase project settings are stored and how they travel in the invite.
- Key format and derivation, and how a wrong key is detected.
- Whether the leaver's cloud transactions stay (assumed yes).
- Exact security rules, including how rules identify the owner and role.
- Whether the Household view also shows income categories.
- Test tool choices in Phase 0 are proposals until the technical analysis validates them.
- Decided: Google Sheets code is excluded from the coverage gate and gets no new tests. The risk is that nothing would catch a change that breaks it, so until it is removed no Sheets code and none of its legacy columns (`ownerKey`, `isAdopted`, `isReadOnly`) is changed, and the Phase 2 migration test checks that they are still there.
- Reaching 90% branch coverage on the large screens (`app/*.tsx`, about 4,000 lines) is the expensive part of the gate. The technical analysis decides, screen by screen, between rendering the screen in a test and moving its logic into a hook or service, using the first coverage report. Any such refactor is done only after tests exist for the behaviour it touches.

## Appendix A: product baseline (2026-11-29)

Condensed from `docs/FUNCTIONAL.md` (last revised 2026-07-18) and the commits since. To be verified in Phase 0.

What the app is: a free personal budget tracker for iOS and Android. Data lives on the phone, works offline, no account. Optional Google Sheets sync for backup and light sharing with a co-owner.

What it does:
- **Dashboard:** balance, income and expense totals for the current billing period, budget health widget, recent transactions.
- **Add or edit a transaction:** calculator keypad (add, subtract, multiply, divide), category picker, date and time, note. The keyboard closes when the category picker opens.
- **History:** browse and search past periods, transactions grouped by date, and an inline button to add a transaction.
- **Budgets and Budget Health:** one optional monthly budget per category; colour by use (under about 80 percent, 80 percent and above, over 100 percent).
- **Reports:** donut chart, All Categories list and spending-evolution bars, driven by an Expense or Income toggle, with a drilldown to a category's transactions.
- **Manage Categories:** create, edit and delete categories (emoji, name, income or expense); adopt categories from other users.
- **Bill Splitter:** split one bill across categories by percentage or amount.
- **Settings:** light or dark theme, month start day (1 to 28), links to category management and sync settings.
- **Sync Settings:** Google account, spreadsheet and tab for transactions and for categories and budgets, manual sync, automatic sync once a day.

Rules that matter: billing periods follow the month start day, not the calendar month; one budget per category; foreign (other users') rows are read-only; the current sync matches other people's transactions by owner, date and amount.

Changes since the July documentation: Expo and package upgrade to the latest version; keyboard closes when opening the category picker; calculator gained division and multiplication; History has an inline "add a transaction" button; native crash fix for Android.

Not present today: accounts, a login screen, tests, CI.
