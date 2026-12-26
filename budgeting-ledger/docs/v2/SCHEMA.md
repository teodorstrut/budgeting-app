# v2 data schema: household sharing

Status: draft 0.5, 2026-12-26 (after Phase 2: clearer names, the document `household/status`, how data is encrypted). Draft 0.4, same day (the household key reaches a new member through a key pair; the backup brings a person to a new phone). Draft 0.3, same day (after the owner's screen review: member status "deleted", ending a household, what is not encrypted, and the rules for leaving; all *assumed* until Phase 2 and Phase 4). Draft 0.2, 2026-12-01 (phase numbers follow PLAN.md 0.2: backup is Phase 1, the spike Phase 2, the data layer Phase 3; tombstone watermark moved to the member document; own transactions restored on a new phone). Companion to [PLAN.md](./PLAN.md). Describes the SQLite schema after the household feature, the cloud (Firestore) layout, and exactly what changes from the schema in `database/schema.ts` today.

## 1. Today (v1) for comparison

```mermaid
erDiagram
    categories ||--o{ transactions : "categoryId"
    categories ||--o| budgets : "categoryId (unique)"
    transactions ||--o| sync_deletions : "transactionId (tombstone)"

    categories {
        INTEGER id PK
        TEXT emoji
        TEXT name
        TEXT type "income or expense"
        TEXT ownerKey "foreign owner, Sheets only"
        INTEGER isAdopted "Sheets only"
    }
    transactions {
        INTEGER id PK
        REAL amount
        TEXT type
        INTEGER categoryId FK
        TEXT note
        TEXT date
        TEXT createdAt
        TEXT updatedAt
        TEXT ownerKey "random install id"
        INTEGER isReadOnly "1 = another person's row"
    }
    budgets {
        INTEGER id PK
        INTEGER categoryId UK
        REAL amount
    }
    sync_deletions {
        INTEGER transactionId PK
        TEXT deletedAt
    }
    settings {
        INTEGER id PK
        TEXT key UK
        TEXT value
    }
    sync_configs {
        INTEGER id PK
        TEXT provider "google"
        TEXT spreadsheetId
        TEXT sheetName
        TEXT lastSync
        TEXT status
    }
```

## 2. After the household feature (v2): local SQLite

```mermaid
erDiagram
    categories ||--o{ transactions : "categoryId"
    categories ||--o| budgets : "categoryId (unique)"
    categories }o--o| household_categories : "remoteId (link, 1 to 1)"
    household_categories ||--o{ household_transactions : "remoteCategoryId"
    household_members ||--o{ household_transactions : "memberUid"
    transactions ||--o| sync_deletions : "tombstone"
    household ||--o{ household_members : "has"
    household ||--o{ sync_cursors : "tracks"

    categories {
        INTEGER id PK
        TEXT emoji
        TEXT name
        TEXT type
        TEXT remoteId UK "NEW: household category id, null = private"
        TEXT ownerKey "legacy, removed with Sheets"
        INTEGER isAdopted "legacy, removed with Sheets"
    }
    transactions {
        INTEGER id PK
        REAL amount
        TEXT type
        INTEGER categoryId FK
        TEXT note
        TEXT date
        TEXT createdAt
        TEXT updatedAt
        TEXT remoteId UK "NEW: cloud document id, null = never shared"
        TEXT ownerKey "legacy, removed with Sheets"
        INTEGER isReadOnly "legacy, removed with Sheets"
    }
    budgets {
        INTEGER id PK
        INTEGER categoryId UK
        REAL amount "linked categories: mirrors the household budget"
    }
    sync_deletions {
        INTEGER transactionId PK
        TEXT remoteId "NEW: which cloud document to withdraw"
        TEXT deletedAt
    }
    settings {
        INTEGER id PK
        TEXT key UK "monthStartDay mirrors the household value when connected"
        TEXT value
    }
    household {
        INTEGER id PK "always 1"
        TEXT projectId
        TEXT ownerUid
        TEXT myUid
        TEXT myEmail
        TEXT myName
        TEXT myRole "owner, manager or member"
        INTEGER keyVersion
        TEXT status "connected, removed, disconnected or ended"
        TEXT lastSyncAt
        TEXT lastError
    }
    household_members {
        TEXT uid PK
        TEXT email
        TEXT displayName
        TEXT role
        TEXT status "active, left, removed or deleted (deleted: no name, no email)"
        TEXT updatedAt
    }
    household_categories {
        TEXT remoteId PK
        TEXT emoji
        TEXT name
        TEXT type
        REAL budget "expense only, null otherwise"
        TEXT updatedAt
    }
    household_transactions {
        TEXT memberUid PK "also my own uid: my shared transactions restored read-only on a new phone"
        TEXT remoteId PK
        TEXT remoteCategoryId FK
        REAL amount
        TEXT type
        TEXT note
        TEXT date
        TEXT updatedAt
    }
    sync_cursors {
        TEXT scope PK "transactions:uid, categories, members or household"
        TEXT cursor
        TEXT updatedAt
    }
```

`sync_configs` stays as it is until Google Sheets sync is removed. It is left out of the diagram because the household feature does not touch it.

Never stored in SQLite: the household key, this phone's private key (used once to receive the household key), the Firebase project settings and the sign-in session. These live in `expo-secure-store`. An unfinished setup (PLAN.md 2.12) also keeps the typed name and email and two notes there or in `settings`, never the password; Phase 3 decides which.

### Invariants the code must keep

1. `categories.remoteId` is unique when set. A household category is linked to at most one local category.
2. `transactions.remoteId` is set only while the transaction's category is linked. Unlinking or recategorising a transaction to an unlinked category clears it and writes a `sync_deletions` row, so the cloud copy is withdrawn.
3. `household_transactions` is a cache of other members' data. It is never edited by the user and can be dropped and rebuilt from the cloud, except rows of a member whose account is deleted: those exist only on the phones that already have them (invariant 8).
4. `household_categories` mirrors the cloud list. A row that disappears from the cloud means the category was deleted. Every local category linked to it is unlinked (it keeps its last name, emoji and budget), and its `household_transactions` rows are removed.
5. For a linked category, the local row's emoji, name, type and `budgets.amount` are overwritten from `household_categories` on every pull. The UI blocks local edits.
6. `settings.monthStartDay` is overwritten from the household settings on join and on every pull. After leaving a household the last value stays, and the user can change it again.
7. When a member leaves or is removed, their `household_members.status` changes and their `household_transactions` rows stay on the phones of the people who remain. On the leaver's own phone the whole `household_transactions` table is emptied, linked categories are unlinked, and `household` is set to `disconnected` or `removed`. The leaver keeps their own rows in `transactions` and nothing else.
8. When a member deletes their account, their cloud entries are deleted, and their member document stays as an empty marker with status `deleted`, without name or email. Other phones clear the name and email in `household_members`, keep the `household_transactions` rows and show them under a neutral label. This differs from `transactionsDeletedAt` (the owner deleted a leaver's data), where the rows are dropped. (the outcome was decided on 2026-12-26; the marker is *assumed*)
9. When the owner ends the household, every phone does what a leaver's phone does (invariant 7), and `household.status` becomes `ended`. (*assumed*)

## 3. Cloud (Firestore) layout

Transactions, categories and budgets are encrypted on the phone with the household key (AES-GCM) before upload. The path of the document is part of what is checked when opening it, so encrypted data cannot be moved to another place unnoticed (Phase 2). Plain text: names, emails, roles and status, the month start day, the delete flag and the timestamps. The name is plain because a person who asks to join has no key yet, and the owner must be able to read who is asking (*assumed*).

```mermaid
erDiagram
    HOUSEHOLD_SETTINGS ||--o{ MEMBERS : "ownerUid"
    HOUSEHOLD_SETTINGS ||--|| HOUSEHOLD_STATUS : "keyVersion"
    MEMBERS ||--o{ ENTRY_TRANSACTIONS : "uid"
    MEMBERS ||--o| JOIN_REQUESTS : "uid (before approval)"
    CATEGORIES ||--o{ ENTRY_TRANSACTIONS : "categoryId inside encryptedData"

    HOUSEHOLD_SETTINGS {
        TEXT path "household/settings"
        TEXT ownerUid
        INTEGER monthStartDay "1 to 28"
        INTEGER keyVersion
        TEXT keyCheck "encrypted constant, detects a wrong key"
        TEXT ownerPublicKey "NEW: lets a joining phone check that the key came from the owner"
        TIMESTAMP updatedAt
    }
    HOUSEHOLD_STATUS {
        TEXT path "household/status"
        INTEGER keyVersion "same number as in household/settings, changed in the same step"
        TIMESTAMP endedAt "NEW: set when the owner ends the household"
    }
    MEMBERS {
        TEXT path "members/uid"
        TEXT email
        TEXT displayName
        TEXT role "owner, manager or member"
        TEXT status "active, left, removed or deleted"
        TEXT deletionsClearedBefore "NEW: tombstone watermark of this member's own entries, written only by that member"
        TEXT encryptedKey "NEW: the household key, encrypted for this person's phone, written by the owner"
        TEXT transactionsDeletedAt "NEW, assumed: set by the owner when a non-active member's shared transactions are deleted"
        TIMESTAMP updatedAt
    }
    JOIN_REQUESTS {
        TEXT path "join_requests/uid"
        TEXT email
        TEXT displayName
        TEXT publicKey "NEW: public half of the key pair made by the asking phone"
        TIMESTAMP createdAt
    }
    CATEGORIES {
        TEXT path "categories/categoryId"
        BLOB encryptedData "encrypted: emoji, name, type, budget"
        TIMESTAMP updatedAt
    }
    ENTRY_TRANSACTIONS {
        TEXT path "entries/uid/transactions/transactionId"
        BLOB encryptedData "encrypted: amount, type, categoryId, note, date"
        BOOLEAN deleted "tombstone"
        TIMESTAMP updatedAt "set by the server"
    }
```

How each cloud collection is read:

| Collection | Written by | Read by | How it is pulled |
|---|---|---|---|
| `household/settings` | owner, managers (month start day) | all members | read on every sync |
| `household/status` | owner | all members and former members | read when access is refused, so the phone can tell "removed", "key was reset" and "household ended" apart |
| `members` | owner (role, status); each member (own display name and `deletionsClearedBefore`; own status only from active to left or deleted, assumed) | all members | read the whole list on every sync |
| `join_requests` | the person asking; also an active member on a new phone, who needs the key again (assumed) | owner | read when the owner opens the household screen |
| `categories` | owner and managers | all members | read the whole list on every sync, then diff. Deleted categories are removed outright, so absence means deleted |
| `entries/{uid}/transactions` | only that member | all members | one query per member: `updatedAt > cursor`. Deletions are tombstones, purged after 90 days by that member, who records the cutoff in their own `members/{uid}.deletionsClearedBefore`. A phone whose cursor for that member is older than that member's `deletionsClearedBefore` re-reads that member's collection in full |

One name is only for the setup check: `setup/rules-v1` can be read by anyone and never exists.

Security rules (published once by the owner; the tested draft is [tech/phase-2-firestore.rules](./tech/phase-2-firestore.rules)) have to enforce:
- writes to `categories` and `household/settings` only for owner or manager;
- writes to `entries/{uid}/...` only when `request.auth.uid == uid` and the caller is an active member; the one exception is the owner deleting the entries of a member who is no longer active (assumed);
- a join request can be written only with a verified email (`email_verified`), and its `publicKey` only by the person asking;
- `encryptedKey` and `ownerPublicKey` can be written only by the owner (assumed);
- the household document can be created only while none exists, and the person who creates it becomes the owner (assumed, PLAN.md 2.12);
- a member can never write their own `role`, and can change their own `status` only to `left` or `deleted`, never back to `active` (assumed; without this nobody could leave by themselves). They can write their own `displayName` and `deletionsClearedBefore`;
- every active member can read `household`, `members`, `categories` and all `entries`;
- a removed member can read and write nothing, except (assumed): read their own member document, so the phone can tell "removed" from a fault, and delete their own entries, name and email when they delete their account;
- after the household has ended, a former member can still read `household/status`, so their phone can say what happened (assumed).

**How the key travels** (PLAN.md 2.8, decided 2026-12-26, proven in Phase 2): the asking phone writes `publicKey`, the owner approves and writes `encryptedKey`, the phone opens it with its private key, and `keyCheck` confirms the result. The invite holds the project settings and the owner's public key, never a secret. The six words give, through scrypt and HKDF, the household key and the owner's key pair (settings: `tech/phase-2-spike.md` 3.2).

## 4. What changes from the old schema

### Existing tables

| Table | Change | Detail |
|---|---|---|
| `categories` | modified | Add `remoteId TEXT` with a unique index (partial, where not null). `ownerKey` and `isAdopted` become legacy: still present, no longer written by new code, dropped when Sheets sync is removed. |
| `transactions` | modified | Add `remoteId TEXT` with a unique index (partial, where not null). `ownerKey` and `isReadOnly` become legacy. Other people's transactions no longer go in this table. |
| `budgets` | unchanged | Same columns. For a linked category the amount is written by the sync, not by the user. |
| `settings` | unchanged | Same table. `monthStartDay` also becomes a household value, mirrored here. |
| `sync_deletions` | modified | Add `remoteId TEXT`, because the transaction row is gone when the tombstone is used. Also used when a transaction is withdrawn (unlinked, recategorised). |
| `sync_configs` | unchanged | Used only by Sheets until Sheets sync is removed. |

### New tables

| Table | Purpose |
|---|---|
| `household` | One row: the connection to the household cloud, my account, my role, key version, status. |
| `household_members` | Cache of members for names (name, email fallback) and roles. Includes people who left. |
| `household_categories` | Cache of the household's canonical category list, including ones not linked to any local category. |
| `household_transactions` | Other members' transactions, keyed by (member uid, cloud id). Replaces the read-only rows that Sheets sync stored in `transactions`. |
| `sync_cursors` | Per-scope pull cursors (one per member's transactions, plus categories, members, household). |

### Behaviour that changes with the schema

| Today | v2 |
|---|---|
| Other people's transactions are rows in `transactions` with `isReadOnly = 1`, matched by owner, date and amount. | They live in `household_transactions`, keyed by (member uid, cloud id). Duplicate and edited rows are no longer a problem. |
| Other people's categories are extra `categories` rows (`ownerKey` set, "From Other Users"), merged by emoji and name. | One household list in `household_categories`; a local category links to it through `categories.remoteId`. |
| The owner key is a random per-install id with no recovery. | The member's Firebase uid is the identity and survives a reinstall. |
| Budgets are one per local category and merged with "highest wins". | A linked category's budget is the household's value, overwritten on every pull. |
| Month start day is a per-phone setting. | Household value, copied into the same setting. |
| Mine / All toggle. | Same label. All is everyone's transactions in linked categories (`household_transactions` and the person's own) plus the person's own private ones, on every screen. |
| Sync once a day after 2 AM. | Push on change, pull when the app opens, plus manual refresh. |

### Migration (Phase 3)

All changes are additive and idempotent, in the same style as today's `createTables()` (`PRAGMA table_info` check, then `ALTER TABLE ADD COLUMN`, `CREATE TABLE IF NOT EXISTS`). No existing row is rewritten. A test opens a database built with the v1 schema and checks that it opens, that the existing data is intact, and that the new tables and columns exist. There is no data migration from Sheets (decided): the Sheets sync will be removed in a follow-up after the household release and replaced by a CSV export. The Phase 1 backup file is versioned and does not include `household*`, `household_transactions` or `sync_cursors`; from Phase 3 on it also includes the `remoteId` links of categories and transactions and the Firebase project settings, so that a backup can bring a person to a new phone (decided 2026-12-26, PLAN.md 2.9), and never the household key, a private key, a password or a session. Files from older versions must keep importing.
