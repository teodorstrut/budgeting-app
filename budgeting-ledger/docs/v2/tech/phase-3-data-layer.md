# Phase 3 technical analysis: the data layer on the phone

Status: draft 0.3, 2026-12-26. Belongs to [PLAN.md](../PLAN.md), Phase 3, and [SCHEMA.md](../SCHEMA.md). Google Sheets sync is removed before this phase. Steps 3.1 to 3.8 are built, pass on the PC and on GitHub, and are on `main`. See section 10. The owner's answers are in section 9. Claims marked **(validate)** have not been tried and are checked in the step that needs them.

## 1. In short

Phase 3 prepares the phone for the household. It adds places to store household data, the encryption, the new backup format and the part that talks to Firebase. **Nobody sees a difference:** no new screen, and without a household every number stays the same.

The most important promise: a phone that already has data updates without losing anything.

Reading the code against the plan turned up eight points where the plan does not work as written or leaves a gap (section 3). One of them, a conflict with Google Sheets, is gone because the sync was removed first. The most important one left: restoring a backup made **before** sharing would have **doubled the shared transactions**.

## 2. The app today (findings)

| Finding | Evidence | Consequence |
|---|---|---|
| Tables and columns are created on every start: check, then add what is missing. There is no version number in the database | `database/schema.ts`, GOTCHAS "Database" | The upgrade is written the same way. It runs again on every start and must do nothing the second time |
| Tried in memory on today's schema with 20,000 transactions: the upgrade takes about 1 ms, later starts under 0.1 ms, and the existing data is unchanged | trial script, 2026-12-26 (on the PC, not on a phone) | The upgrade is not a performance risk |
| SQLite does not nest transactions, and four places write their own `BEGIN` / `COMMIT` / `ROLLBACK`. The safest version is private to the backup code | `transactionService`, `budgetService`, `backupRepository.inTransaction` | That version becomes a shared helper, because later phases must save a change and "to be sent" together |
| Google Sheets sync was removed just before this phase, with its tables and columns. An updated phone and a new install have the same tables | `database/sheetsCleanup.ts`, GOTCHAS | The upgrade starts from one known set of tables. A phone that skips versions gets both changes in one start, so that is tested too (`tests/support/sheetsEraDb.ts`) |
| The whole database is encrypted with a key that exists only on that phone | `database/connection.ts`, `app.config.js` | A database file cannot be copied into the app for a test (3.8) |
| A test lists the exact columns of the exported tables | `tests/services/backupService.test.ts` | It fails as soon as the new columns exist. That is its purpose: the backup format is raised in the same phase |
| Notes have no length limit in the app. The security rules allow 8,000 characters of encrypted text per transaction | `app/add.tsx`, `firebase/firestore.rules` | A very long note would be refused, together with the up to 499 others sent in the same step (3.7) |
| Manage categories writes to the database directly, without a service | `app/manage-categories.tsx` | Fine in Phase 3. Phase 5 has to route it through a service, or a change to a shared category is missed |

## 3. What has to change in the plan

### 3.1 The household gets its own list of changes to send
The plan remembered only which transactions have to be **withdrawn** from the cloud, in the deletion table of the Google Sheets sync. That table is gone. And nothing remembered which **new or changed** transactions still have to be sent, for example after a day without internet.

**Change:** a new table `household_outbox` holds one row per shared transaction that still has to be sent or withdrawn. It survives closing the app. Sending the same row twice is harmless, because the cloud id stays the same.

### 3.2 Restoring a backup from before sharing
The plan matches restored transactions with the cloud by cloud id. A backup made before a category was shared has no cloud ids, and neither does any backup made with today's app. Every shared transaction would then exist twice.

**Change:** the encrypted part of a shared transaction also holds its number on the phone and its creation time. Backups already keep both exactly. They are matched first by cloud id, then by this pair. An edit changes neither.

### 3.3 "The newer change wins" needs the same clock
The plan compares the phone's time of change with the cloud's. The cloud's time is when the change **arrived**, which can be days later, so an old change could win.

**Change:** the encrypted part also holds the phone's own time of the change, and only those two are compared. The server's time is used only to find out what is new.

### 3.4 The Firebase project settings go into the database
SCHEMA.md keeps them in the phone's secure storage. A restore has to replace everything or nothing, and secure storage cannot take part in that. The settings are not secret (every invite contains them), and the database is encrypted.

**Change:** they are stored in the `household` row. Secure storage keeps only secrets: the household key, the session, the private key while joining and, on the owner's phone only, the six words, because the owner can have them shown.

### 3.5 The backup needs two more things for a new phone
- **The owner's public key.** Without it, a new phone cannot tell that the household key really came from the owner. The invite carries it for the same reason.
- **The person's own Firebase id.** Without it, the app cannot notice that somebody signs in with a different account than the backup belongs to.

Neither is secret.

### 3.6 No strict links between the household copies
SCHEMA.md links `household_transactions` to `household_categories` with a foreign key. The app reads categories first and transactions afterwards. If someone adds a category and a transaction in between, the transaction arrives before its category, and the database refuses it (tried). That would stop the whole sync.

**Change:** no foreign keys between the copies. A transaction without a known category stays invisible until the category arrives.

### 3.7 Reading in pages must not skip anything
Up to 500 transactions sent in one step get the same server time. If a page ends in the middle of them, "everything later than this time" would skip the rest.

**Change:** the bookmark is the exact server time **and** the last cloud id, and only transactions need one, per person. Categories and members are read in full every time, so `sync_cursors` gets simpler. **(validate)** on the Firestore emulator.

Texts too long for the rules are noticed **before** sending, so one note cannot block all the others. What the person is told is settled in Phase 6.

### 3.8 The upgrade test works differently
The plan says: open the app on an old database file. That is impossible, because the file is encrypted per phone. A test-only way in is not allowed either.

**Change:** the test does what a real update does. It installs the app **as it was before Phase 3**, enters data, installs the new app over it and checks that everything is there. The old app is built from a fixed commit, on GitHub and for the emulator only.

## 4. The new tables

Existing tables: `categories` and `transactions` each get one new column, `remoteId` (empty = not shared, never used twice). Nothing else changes.

| Table | One row per | Columns |
|---|---|---|
| `household` | this phone (at most one) | `id` (always 1), `projectId`, `apiKey`, `appId`, `ownerUid`, `ownerPublicKey`, `myUid`, `myEmail`, `myName`, `myRole`, `keyVersion`, `status`, `lastSyncAt`, `lastError` |
| `household_members` | person | `uid`, `email`, `displayName`, `role`, `status`, `updatedAt` |
| `household_categories` | shared category | `remoteId`, `emoji`, `name`, `type`, `budget`, `updatedAt` |
| `household_transactions` | transaction of another member | `memberUid` + `remoteId`, `remoteCategoryId`, `amount`, `type`, `note`, `date`, `updatedAt` |
| `household_outbox` (new) | shared transaction still to be sent | `remoteId`, `action` (`save` or `withdraw`), `queuedAt` |
| `sync_cursors` | person | `memberUid`, `serverTime`, `lastRemoteId` |

- `save` holds no content: what is sent is read from `transactions` at that moment, so it is always the latest state.
- `type`, `role`, `status`, `action`, `amount` and the single household row are checked by the database itself, as `amount` and `type` of transactions are today.
- Indexes: `remoteId` (unique, only where set), and `household_transactions` by date and by category.

## 5. Encryption

Moved from the Phase 2 trial, whose settings stay as they are (`phase-2-spike.md` 3.2), into `services/household/`:

| Part | Content |
|---|---|
| Keys | the six words to the household key and the owner's key pair; the member's key pair; the check code; making six new words from the EFF list |
| Encrypting | AES-GCM with a new random number each time; the place in the database is part of the check |
| Shape | the text starts with a format number, so the app can recognise a newer format later. A transaction holds `amount`, `type`, `categoryId`, `note`, `date`, `localId`, `createdAt`, `changedAt`; a category holds `emoji`, `name`, `type`, `budget` |
| After decrypting | every value is checked as strictly as in a backup, because it comes from another phone. One damaged record is skipped and reported, and never stops the sync |

New libraries: the three `@noble` packages (licences checked in Phase 2). Known results from Phase 2 are kept as fixed test values, so a library update that changes a key makes a test fail. The word list carries its licence and source in its file (PLAN.md 2.8).

## 6. Backup format 2

New in the file: `remoteId` per category and transaction, and a `household` block or `null`:

```json
"household": { "projectId": "…", "apiKey": "…", "appId": "…", "ownerPublicKey": "…", "myUid": "…" }
```

- **Never in the file:** the household key, the six words, a private key, a password, a session, other people's names or transactions.
- **Files made with today's app keep importing**, for ever. They count as "no household, nothing shared".
- **Today's app cannot read the new files.** It says that the file comes from a newer version, as built in Phase 1.

What a restore does:

| The backup | The phone | Result |
|---|---|---|
| no household | no household | as today |
| household A | no household | restored, and household A is remembered. The person signs in and gets the key (Phase 4). Newer shared transactions come from the cloud (Phase 6) |
| any | in a household | refused before anything changes. The message says: "Reset all data", import, then sign in again (Q2) |

Because an import never meets a live household, it does not have to clean up `household_outbox`, the bookmarks or other people's transactions. "Reset all data" does that: it empties every household table and deletes the household secrets from secure storage. Phase 3 builds this part of the reset, Phase 4 its texts.

The comparison between restored and cloud transactions is written and tested in Phase 3 as a pure function. Phase 6 connects it.

## 7. Talking to Firebase

- `SyncTransport` is the only part that knows Firestore. It sends and receives **encrypted** records only, so it cannot leak anything readable.
- Phase 3 covers reading the household, members and categories, and reading and sending transactions. Joining, approving and removing come in Phase 4.
- There are two versions: the real one (Firestore lite) and one in memory for tests, which lives under `tests/` and never gets into the app.
- **The same set of tests runs against both.** Otherwise the in-memory version could behave differently from Firebase, and the tests of later phases would prove nothing.
- The real one is tested on the local Firestore emulator, together with the 178 rule tests from Phase 2. They get their own command and a new job on GitHub (Java 25). `npm test` keeps working without them.
- `firebase` becomes a dependency of the app, but no screen loads it yet. A check makes sure that it is not loaded at start.

## 8. Steps

| Step | Content | Done when |
|---|---|---|
| 3.1 | SCHEMA.md and PLAN.md corrected (section 3), with the owner's answers | the documents agree with each other |
| 3.2 | Shared transaction helper; new columns and tables | a database from every earlier version opens with all its data; a second start changes nothing |
| 3.3 | Code that reads and writes the new tables | every rule of section 4 has a test |
| 3.4 | Encryption, word list, secure storage | results equal the Phase 2 values; wrong key, wrong place and damaged data are refused |
| 3.5 | Backup format 2 and the restore rules | the frozen file of version 1 still imports; a new frozen file for version 2; no secret in the file |
| 3.6 | `SyncTransport`, the in-memory version, the comparison after a restore | the shared tests pass in memory |
| 3.7 | The Firestore version; the rule tests on GitHub | the same tests pass on the Firestore emulator |
| 3.8 | The update test on the emulator: old app, data, new app | green on GitHub |
| 3.9 | TECHNICAL.md, GOTCHAS.md, closing note | the owner has updated their own phone and compared the totals |

Suggested pull requests: 3.1 to 3.5 with 3.8 (the data on the phone), then 3.6 and 3.7 (the connection), each with 3.9's documents for its part. Every step keeps all checks green, and the 90% coverage gate has no exclusion for the new code.

### Risks

| Risk | Protection |
|---|---|
| The update damages existing data | Only additions, no existing row is rewritten; tests from every earlier version; the update test of step 3.8. **The owner makes a backup before installing the first build with Phase 3** |
| A mistake shows only once a household exists | Nothing uses the new tables before Phase 4. The hand-calculated totals of Phase 0 stay the reference |
| The old app cannot be built on GitHub some day | Its result is kept in the cache and can be rebuilt from the fixed commit. If that stops working, the step becomes a manual check **(validate)** |

## 9. The owner's answers (2026-12-26)

The owner asked for the simplest version with the least to build.

**Q1. Own shared transactions on a new phone: always editable**, with or without a backup. This replaces "read-only without a backup" (2026-12-01).
- They go into `transactions`, like any other own transaction, so editing, deleting and backups work unchanged.
- It is less to build: that way is needed anyway for transactions shared after the last backup. Read-only would have needed its own place, labels and rules.
- Their categories come back linked. After restoring a backup made before sharing, the matching screen comes first (*assumed*, Phase 6).

**Q2. No import while the phone is in a household.** The person presses "Reset all data", imports, and signs in again as on a new phone.
- No new screen or button: one message, and a reset that also clears the household from the phone.
- The cloud does not change and the person stays a member, so it works for the owner too, who cannot leave.
- After signing in again the restored transactions are recognised (3.2), so nothing appears twice.
- One rule for every backup, also one from the same household (*assumed*: less to build and to explain).
- The price: transactions that are not in the backup and were never shared are lost, as with every import. The owner needs the six words again.

Settled in their own phase: the texts of the reset (Phase 4), how the app says that the old phone should no longer be used (Phase 4), and the message for a note that is too long (Phase 6).

## 10. Progress

**3.2, tables and the shared helper (2026-12-26).** `database/schema.ts`, `database/transaction.ts`.
- The git history has seven table layouts, from April to December 2026. The update is tested from all of them: every row stays, a second start changes nothing, and a start interrupted at any statement is finished by the next one. Layouts since the database is encrypted (2026-04-23) end up exactly like a new install.
- The four places that wrote their own `BEGIN` / `COMMIT` now use `inTransaction`. Saving budgets and split bills therefore takes the write lock at the start instead of at the first change; with one connection nobody notices.
- `household` allows an empty owner, account and role: after restoring a backup they are not known before the person signs in (section 6).
- The test that lists the exported columns names `remoteId` as not exported yet. Step 3.5 adds it with format version 2. Until then nothing sets it.
- Tried on the emulator's encrypted database in step 3.8.

**3.3, code for the new tables (2026-12-26).** One file per table in `database/repositories/`.
- An outbox entry is removed only if it is still the same one that was sent (`remoteId` and `queuedAt`). A change made while the first was being sent stays in the list. The time always moves forward, also when the clock of the phone is set back.
- `householdRepository.forget()` is what "Reset all data" and leaving need: it empties the six tables and every `remoteId`, and leaves the person's own rows as they were.

**3.4, encryption and secure storage (2026-12-26).** `services/household/`: `encryption.ts`, `keys.ts`, `wordList.ts`, `records.ts`, `secrets.ts`.
- Keys, check code and an encrypted text are the same as those made with the Phase 2 file. These values are fixed in the tests.
- Two texts that cannot be read are told apart: written by a **newer** version of the app, or **damaged**. A text is refused if a single byte, the key, the person or the id is different.
- A transaction or category that is too long for the security rules is refused before sending (`RecordTooLongError`). A note may have about 5,700 plain characters.
- **Known limit:** Firebase could hand out an older version of the same transaction, because an old text is still genuine. Encryption alone cannot notice that.
- Secure storage has four fixed names, so that "Reset all data" can delete all of them. Phase 4 has to keep the whole sign-in under `household_session`.
- Jest translates the `@noble` libraries, because they come only as ES modules.

**3.5, backup format 2, import rule, reset (2026-12-26).**
- **New status `restored`** for the household after an import. `disconnected` already means "this person left", and somebody who left must not be asked to sign in again.
- A phone that left, was removed, or whose household ended makes backups without a household and without cloud ids. A file with cloud ids but no household is refused.
- An import on a phone whose household is not `connected` is allowed and forgets that household. So a wrong file can be replaced by the right one without a reset.
- The refusal is checked inside the restore's own transaction as well, not only on the screen.
- "Reset all data" is now all or nothing. If only a secret cannot be deleted, the data is already gone, and the message says that the reset failed; pressing it again finishes it.
- For someone without a household, the new file differs from version 1 only by the empty new fields (compared byte by byte).

**3.6, the connection and the comparison (2026-12-26).** `services/household/syncTransport.ts` (what a connection can do), `matchAfterRestore.ts`; for tests `tests/support/memoryTransport.ts` and the shared tests in `tests/services/household/transportContract.ts`.
- **One person's transactions must be sent one step after the other, never side by side.** Otherwise a step with an earlier server time could arrive after a later one, and a phone whose bookmark is already past it would never see it.
- Failures have three kinds: `offline`, `refused` and `failed`.
- The comparison sorts every own transaction into: change here, send, link, add, or "withdrawn in the cloud". What to do with the last kind is decided in Phase 6; the rows stay in any case.
- Without a creation time a transaction is not recognised by its number. It would then appear twice, which is better than overwriting a different one. The app itself always stores a creation time.
- One that this app cannot open is left alone on both sides.

**3.7, the Firestore version (2026-12-26).** `services/household/firestoreTransport.ts`. The rules are now in `firebase/firestore.rules`, their 178 tests in `tests/firestore/`.
- The same shared tests pass in memory and on the Firestore emulator. `npm run test:firestore` runs them together with the rule tests, about 40 seconds. It has its own job on GitHub, and the required check `e2e` waits for it.
- **The bookmark of 3.7 works as planned**, also for many transactions with the same server time and for times that differ by a millionth of a second. (validated)
- The tests were checked with deliberate mistakes in the Firestore version. Two went unnoticed at first; both now have a test.
- Firebase writes every refused request to the phone's log, with the project's key and ids. The app switches that off.
- `firebase-tools` is not a dependency. The script fetches a pinned version, because only these tests need it. The licence check therefore does not cover its own parts; nothing of it reaches the app.
- A test makes sure that no screen reaches Firebase or the encryption libraries with a normal import. Only `import()` is allowed, so the start stays fast.

**3.8, the update test (2026-12-26).** `scripts/run-update-test.sh` with two flows in `.maestro/update/`.
- On GitHub the old app is `main` just before Google Sheets sync was removed (`0641198`). So one test covers both changes to the tables. On the PC it was an earlier local build with Google Sheets and backup, whose exact commit was not noted.
- **Passed on the emulator (Android 14) at the first attempt.** Transactions, totals, a created category, the theme and the start day are there after the update. The app goes on working, also after a second start, and imports the backup that the old app made (format 1).
- With the app's data erased between the two parts, the test fails, as it should.
- On GitHub the old app is built once and then kept in the cache (job `old-apk`). The update runs as a fifth group next to the other flows, so the required check `e2e` covers it. **Both new jobs have not run on GitHub yet (validate).**
- The script refuses to run on anything but an emulator, because it erases the app's data.
- **All twelve regular flows** ran on the new app as well, with a real encrypted database and secure storage. All passed, `12-backup-restore` only after the correction below.
- `12-backup-restore` first failed: since Google Sheets is gone, Settings is shorter and "Database reset successfully." can appear under the edge of the screen. The pull request that removed Google Sheets had already made the flow scroll to it; with `main` merged in, it passes. A person still has to scroll to see the message.

### Closing note (2026-12-26)

Built and tested: everything in section 8 up to 3.8, and the documents of 3.9. On `main` since 2026-12-26 (pull request #30), with all checks green on GitHub, the jobs `firestore` and `old-apk` and the group `flows (update)` included. **Phase 3 is not closed yet.** Left:
1. The owner makes a backup, updates their own phone and compares the totals (balance, income, expenses, budgets, number of transactions).

What Phase 4 has to know:
- The whole sign-in is one value in secure storage, `household_session`, so that the reset finds it.
- New values for `status` or `role` are easy to add only before the first household exists (GOTCHAS, "Database").
- Encryption and `scrypt` have not been timed on a real phone.
- The transport gets a finished Firestore connection. Creating it from the household's project settings and the sign-in is still to be written.
- Texts are open for: the reset in a household, "do not use the old phone any more", and the six words the owner needs.
