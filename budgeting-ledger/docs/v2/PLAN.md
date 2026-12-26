# v2: household sharing. Functional decisions and phased plan

Status: draft 0.8, 2026-12-26. Written from the design discussions with the product owner. Phase 0 is closed (owner, 2026-12-01); the household code of Phase 3 is not used by any screen yet. The undrawn screens are drawn (section 3). Phase 1 is closed (2026-12-26, see `tech/phase-1-backup.md` 12): built, tested, on `main`, and the owner's real data was exported on one phone and restored on another with matching totals. Phase 2 is done with the result **go**, accepted by the owner (2026-12-26, `tech/phase-2-spike.md` 8). Google Sheets sync is removed before Phase 3 (owner, 2026-12-26). Phase 3 is on `main` with all checks green (pull request #30, 2026-12-26); it closes when the owner has updated their own phone and compared the totals (`tech/phase-3-data-layer.md` 10). The owner does that later; Phase 4 has begun (`tech/phase-4-membership.md`).

Changes since draft 0.7, 2026-12-26:
- After a key reset, everyone needs a **new invite** (section 2.8). Found in the Phase 4 analysis ([tech/phase-4-membership.md](./tech/phase-4-membership.md), section 3), which also says how the invite travels.
- The update test from the old app is **removed once v2 is on both phones of the owner's household** (owner; Phase 8).

Changes since draft 0.6, decided by the owner on 2026-12-26 (the simplest way that works):
- On a new phone, the person's **own shared transactions come back editable**, with or without a backup (section 2.5). This replaces "read-only" from 2026-12-01.
- **No import while the phone is in a household.** The person presses "Reset all data", imports, and signs in again as on a new phone (section 2.9). The reset clears the phone only, never the cloud.
- Corrections from the Phase 3 analysis ([tech/phase-3-data-layer.md](./tech/phase-3-data-layer.md), section 3): how restored transactions are recognised, which clock decides, and how the update is tested.

Changes since draft 0.5:
- **Google Sheets sync is removed now, before Phase 3**, instead of after the household release (owner, 2026-12-26; section 2.11). The CSV export stays a follow-up.

Changes since draft 0.4, from Phase 2 on 2026-12-26:
- The end-to-end tests of the household features use a **test-only Firebase project**, not the emulators (section 4, test isolation).
- What the spike changed: the check code and key settings (2.8), the setup check with real answers (2.12), and new points for Phase 4 (section 4).
- Clearer names in the cloud and on the phone, such as `transactions` instead of `tx` ([SCHEMA.md](./SCHEMA.md)).
- The confirmation for removing someone also says when the person will see it (section 2.7).

Changes since draft 0.3, from the owner's answers later on 2026-12-26:
- The key reaches a new member through a **key pair**; the invite holds no secret (section 2.8). Phase 2 must prove it.
- A **backup is the main way to a new phone** (section 2.9). Without one: open the invite first, then sign in.
- Only the **owner** can show the household key, behind the phone's screen lock (section 2.8).
- "Import" becomes **"Add"** for a household category that is not on the phone yet.
- **One list of messages** (section 2.6).
- An unfinished setup can be **continued** later, and the connection check shows what is missing (new section 2.12).
- After ending the household, the app shows **how to delete the Firebase project** (section 2.2).
- The pill says **"Mine / All"** on every screen, and All includes the person's own private transactions everywhere (section 2.5).

Changes since draft 0.2, from the owner's review of the household screens on 2026-12-26:
- The boards that contradicted this plan are corrected: approving happens in the app, a leaver keeps only their own transactions, sync runs on each change and when the app opens, not everything is encrypted, and names are shown instead of emails.
- After a key reset, everyone joins again (section 2.6 and 2.8). "Remind the owner" is removed, because there are no notifications in release one; they are the new Phase 9.
- The second pill on History stays "All" (section 2.5).
- New screens for leaving, removing someone, deleting an account and ending the household (section 3).

Changes since draft 0.1 (2026-11-29), all decided by the owner on 2026-12-01:
- New **Phase 1: backup and restore** (full export and import of the app's data). The Firebase spike is now Phase 2, and every later phase moves up by one (Phases 0 to 8).
- Household screens are ordinary features, merged to `main` phase by phase, with no gate. Every phase ends with something that can be tested end to end (section 4).
- The owner can delete a leaver's shared transactions from the cloud, with a confirmation modal. They stay by default.
- On a new phone, a member's own shared transactions come back from the cloud as read-only (replaced on 2026-12-26: they come back editable).
- Tombstones are purged by each member, with a per-member watermark.
- Key word list: EFF large list. Join requests require a verified email. One invite code carries the project settings and the key (replaced on 2026-12-26). The Household view includes income. One household per phone. Android only for release one.
- Google Sheets stays through the household release and is removed in the follow-up, together with "From Other Users".
- A fallback ladder if the Firebase spike fails. A v1 patch release after the baseline tag. All not-yet-drawn screens are drawn before Phase 2.
- Phase 0 status brought up to date.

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
- Sign-up has one extra field, "Your name", shown to the household next to the person's transactions. The email is the fallback when no name is set. **Screens show names, and an email appears in as few places as possible.** (decided 2026-12-26) It stays only where it helps the owner recognise someone who asks to join, and on the person's own sign-in, sign-up and waiting screens (*assumed*).
- **Join requests require a verified email.** The rules check `email_verified` before a person can write a join request, so a mistyped or fake address cannot become a member. (decided 2026-12-01)
- Identity is the member's Firebase account, so it survives a reinstall or a new phone.
- Local SQLite stays the source of truth for the person's own data. The cloud is a shared mirror.
- Transactions, categories and budgets are end-to-end encrypted on the phone with a shared six-word household key. **Not encrypted:** names, emails, roles and member status, the month start day, the delete flag and the time of each change. The app says so where it promises encryption. (owner, 2026-12-26: state the exception; that the name is plain follows from SCHEMA.md, because a person who asks to join has no key yet, and is *assumed*)
- Currency: none. One universal currency, no currency handling.
- **One household per phone** in release one. To join another, leave the first. Several households would need a household id on every table and is a later, larger change. (decided 2026-12-01)

### 2.2 Roles
- **Owner:** the person who created the household. Approves and removes members, can reset the key, and is always allowed to manage categories.
- **Manager:** a member the owner has given the right to manage the household's categories, budgets and month start day. One checkbox per member. No other power.
- **Member:** everyone else.
- Only the owner changes roles. The owner has a "Manager rights" screen, reachable from the household screen and from Manage categories.
- Firebase project ownership cannot be delegated in the app. It stays with whoever created the project.
- **The owner cannot leave or hand over ownership in release one.** To end a household the owner uses **"End the household"** (next bullet). Ownership transfer is a possible follow-up. A lost owner account means the household cannot be managed any more; this is documented as a known limit in the owner guide. (decided 2026-12-01)
- **Ending the household** is one action on the owner's household screen, behind an explanation and a second step where the owner types END. (screen asked for by the owner, 2026-12-26; the details are *assumed*) It does in one go what removing every member and resetting the key would do: all shared transactions, categories and budgets are deleted from the cloud, nobody has access any more, and no new key is made. Everyone keeps their own transactions, and their linked categories become private. The app cannot delete other people's sign-in accounts or the Firebase project itself, so the last screen does it with the owner: once END is confirmed, it shows three short steps and a button that opens the project's settings in the Firebase console. (asked for by the owner, 2026-12-26)
  - The steps, from Google's help page (read 2026-12-26): open Project settings, General; choose Delete project at the bottom; tick every box and confirm. Google keeps the project for 30 days, and a project owner can restore it in that time.
  - The help page gives the address with a placeholder instead of a project id. Whether a link with the household's own project id opens the right page is checked in Phase 4.
  - **Order matters:** a phone learns that the household ended by reading it from the project. If the project is deleted first, that phone can only say that the household cannot be found. The screen therefore suggests waiting until everyone has opened the app, and that case has its own message with "Stop sharing". (board `R11` accepted by the owner, 2026-12-26)
  - The steps stay reachable in Settings after the screen is closed. (as on board `R11`)

### 2.3 Household categories and budgets
- One household-wide list of categories, each with emoji, name, type (income or expense) and, for expenses, a monthly budget.
- Written only by the owner and managers. Everyone else sees it read-only.
- The form is one screen used for adding and editing. The row menu offers **Edit** and **Delete** only. There is no archive and no merge. A category can be linked and relinked at any time.
- Deleting a household category removes it for everyone. On every phone it becomes an ordinary private category with its last name, emoji and budget. Each person keeps their own transactions. Each phone withdraws its shared transactions for it, and other people's transactions in it disappear from the phone.
- A single month start day (1 to 28) applies to the whole household. It is set by the owner or a manager and copied to each member's phone when they join and whenever it changes. Nothing is lost when it changes, because periods are computed when a screen loads. A person who leaves keeps the household's value and can change it again.

### 2.4 Linking local categories to household categories
- A local category is either **linked** to one household category, or **private**. At most one local category per household category.
- A private category is not shared, not backed up to the cloud, and does not count toward any household category or cap. Only its owner sees it, in their own Mine and All views (section 2.5). Private categories staying on the phone is final for the first release. (The full file export of Phase 1 is the person's own backup of private data.)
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
- **New phone or reinstall without a backup** (with one, see section 2.9): after signing in and getting the key, the person's own shared transactions come back from the cloud as **ordinary, editable transactions**, in the person's own table. (decided 2026-12-26, replaces "read-only" of 2026-12-01: the way back into the own table is needed after a backup anyway, so this is less to build, and the next backup contains them) Private transactions were never in the cloud and are lost. A backup is how a person protects those.
  - The categories they belong to come back too, already linked. After restoring a backup made before sharing, the matching screen comes first, and only what is still missing is created. (*assumed*, settled in Phase 6)
  - The old phone should not be used any more: two phones that edit the same person's transactions can drift apart. How the app says so is settled in Phase 4.
- Views are **Mine** (everything of mine, shared or private) and **All**, also called the Household view in this plan: everyone's transactions in linked categories, plus the person's own private ones. The switch is the app's existing small pill group (as the Mine / All one on History today), not a wide tab bar. **Ledger and Reports open on All** when the person is in a household, with the pill in the header to switch to Mine (only their own contribution); the pill replaces the Mine / All toggle that sits above Recent Transactions on Ledger today. History keeps its existing Mine / All pill where it is. (decided 2026-12-01) The label is **"Mine / All" on every screen**, not "Household". (decided 2026-12-26) **All means the same on Ledger, Reports and History: it includes the person's own private transactions.** (decided 2026-12-26; replaces "private transactions are left out on Ledger and Reports")
  - Private transactions still never leave the phone. Nobody else sees them or their effect.
  - Consequence: the balance, income, expense and report totals under All can differ between two members, because each one adds their own private transactions. The numbers of a household category (spending, cap, who spent what) are the same for everyone.
  - A private category that has its own budget also shows in Budget Health under All, marked as private. (*assumed*)
  - With nothing linked yet, All shows the person's own money and offers to link categories, instead of an empty screen.
- **Other people's transactions are visibly read-only.** Each one shows a lock next to the author's name, and the lists carry a one-line legend. Tapping one opens the normal transaction details screen in a read-only form: same fields, nothing editable, no Save or Delete, a "Read-only" mark and "Added by <name>". (decided 2026-12-01) The person's own transactions are never read-only. (decided 2026-12-26)
- The Household view shows **both expense and income categories**, with the existing Expense/Income toggle. The household budget for an expense category is compared with everyone's spending in it for the period. (decided 2026-12-01)

### 2.6 Sync
- Push when something changes (debounced), pull when the app opens, plus manual refresh. This replaces the once-a-day sync. Free quotas are not a concern at this volume; Phase 6 measures it, in particular the backfill when a category with years of history is linked.
- Per-member pull by server timestamp. Categories and members are read in full on every sync.
- Deleted transactions are tombstones kept for 90 days. **Each member purges their own old tombstones and records their own watermark** (`deletionsClearedBefore`) in their own member document, which only they can write. A phone whose cursor for that member is older than that member's watermark re-reads that member's collection in full. This replaces the single household-wide watermark of draft 0.1, which nobody could have written under the "write only under your own uid" rule. (decided 2026-12-01)
- One banner covers sync problems (offline, household unreachable, key reset, removed). After a key reset the banner leads to **joining again**, not to typing a new key: each person brings their own local transactions, and the shared ones are only a copy of them. (decided 2026-12-26)
- **One list of messages for the whole app** (board `N2`), with one text per problem and where it appears. The second list (`L4`) is gone. (decided 2026-12-26) It has ten messages: wrong email or password; not approved yet; offline; household unreachable; storage busy; this phone needs the key; key reset; removed; household ended; household not found.

### 2.7 Members leaving or removed
- Their linked categories on their own phone become private. Other members' transactions are deleted from their phone and nothing of the household's stays there. **They keep their own transactions and that is all.** (reconfirmed by the owner, 2026-12-26) A removed person's phone does this the next time the app opens and learns of the removal.
- Leaving and removing someone each sit behind a confirmation that says what changes. (screens asked for by the owner, 2026-12-26) The confirmation for removing someone also tells the owner that the person will only see it the next time they open the app, and that the owner may want to tell them personally: there are no notifications in release one. (decided 2026-12-26)
- The people who remain keep their past transactions, so past months stay accurate, and the leaver's transactions **stay in the cloud by default**, so someone who joins later sees them too.
- **The owner can delete a leaver's shared transactions** from a member who has left or been removed, behind a confirmation modal that says the data cannot be brought back. Remaining phones then drop that member's transactions on their next sync. (decided 2026-12-01; limiting it to members who are no longer active, and the way other phones learn about it, are *assumed* and settled in Phase 2 and Phase 4)
- A removed member cannot read or write anything new. A removed or demoted manager only loses edit rights, and a demoted manager keeps their links.
- **Deleting an account.** Leaving and deleting are two different things: leaving keeps the person's sign-in account and, by default, their shared transactions. A person must also be able to delete their account from the app, and Google Play requires it before a public release, together with a web page that explains how to ask for it. (owner, 2026-12-26: account deletion is part of the design.) The details are *assumed* and settled in Phase 4:
  - "Delete my account" is offered in the household settings and as an extra choice when leaving, behind a confirmation that says it cannot be undone.
  - It leaves the household, deletes the person's own shared transactions and personal details (name, email) from the cloud, and then the Firebase sign-in account. The private data on their own phone is not touched.
  - This is the exception to "stay in the cloud by default" above. **The people who remain keep the copies already on their phones, without the person's name or email** (shown under a neutral label), so their past household totals stay right. (decided 2026-12-26)
  - Consequence: the copies exist only on those phones. Someone who joins later, or a member who moves to a new phone, does not get them, so their past household totals are lower.
  - **Notes stay in those copies** and may mention a name or something personal. The app cannot change them on other people's phones, so the screen says so before the person confirms. (accepted by the owner, 2026-12-26)
  - The person enters their password again to confirm. (shown to the owner and accepted, 2026-12-26; Firebase requires a recent sign-in for this)
  - A member who was removed must still be able to delete their own data and account, although they can no longer read or write anything else. The "You were removed" screen offers it.
  - The owner cannot delete their account while the household exists; ending the household comes first.
- Anyone who left must send a new request to join again.

### 2.8 Household key and invite
- The key is created on the owner's phone during setup. It is six words from the **EFF large word list** (7,776 words, about 77 bits). The list is CC BY 4.0 data, which the licence policy allows; the attribution stands in `services/household/wordList.ts` and belongs in the third-party notices of Phase 8. (decided 2026-12-01; licence corrected 2026-12-26: EFF's copyright page names 4.0, and the licence check covers installed packages only, so there is no exception to enter)
- **The invite carries only the Firebase project settings, and no secret.** It is a web link and a QR code with the same content: one phone shows the code, the other reads it with its own camera, and the link opens the app (owner, 2026-12-26). It can be sent through any app, does not expire and needs no cleaning up. Anyone who has it can ask to join; only people the owner approves get in. (decided 2026-12-26; replaces "one invite code carries the settings and the key, handed over in person" of 2026-12-01)
- **The key reaches a new member through a key pair.** The joining phone makes a key pair and puts the public half in its join request. When the owner approves, the owner's phone encrypts the household key to that public half, and only the joining phone can open it. (decided 2026-12-26, over a link that carries the encrypted key with the other half in Firebase: a link sent through a Google service would leave both halves with one company, and the halves need expiry and cleaning up)
  - Members never see or type the six words. The words are the owner's own recovery.
  - Limits: the owner must be sure who they approve, and Firebase must not swap the public half on the way.
  - **A check code on both phones** makes a swap visible. The owner's screen and the waiting screen show the same code, and the owner is asked to compare it, not forced to. (*assumed*) It has **twelve digits in three groups**, as on the boards, and is slow to compute, because whoever swaps the key could otherwise try key pairs until the code matches. (Phase 2, 2026-12-26: about 4.5 years of work for one graphics card)
  - The opposite direction needs protection too: the joining phone must be able to tell that the key came from the owner, or a swapped key would make it encrypt data for someone else. So the invite also carries the owner's public key, which is not secret. The owner's key pair is made from the six words, so it survives a change of phone. (proven in Phase 2)
  - **Phase 2 has proven this way** with two clients (2026-12-26).
- **Only the owner can show the key**, on the household screen, behind the phone's screen lock. Members have no such button. (decided 2026-12-26) If the owner loses both the phone and the six words, the household must be reset. A phone without a screen lock shows it directly. (owner, 2026-12-26)
- **Getting the key on a new phone:** the owner types the six words. A member makes a new key pair, and the owner approves the new phone once, with the same check code. (follows from the decisions above; the details are *assumed*)
- There is no re-encryption. If the key is lost, the owner resets it. This deletes everything shared in the cloud, creates a new key, and the owner shares categories again. Members join again with the new key and link their categories again (accepted by the owner, 2026-12-26). They need a **new invite**, because the invite carries the owner's public key, which is made from the six words. (Phase 4 analysis, 2026-12-26) Every household category becomes private on each phone.
- The reset sits behind a two-step warning: first a full explanation of what is lost, then the owner must type RESET. Each phone keeps its own transactions; only data that exists only in the cloud, such as a lost phone's transactions, is gone for good.

### 2.9 Backup and restore (Phase 1)
- A full export of the app's data to one file, and a full import of that file, in Settings. **Decided 2026-12-01, and built first, before any household work**, to protect the owner's data while the app changes underneath.
- The export contains: categories, budgets, transactions, and the settings (month start day, light or dark theme). It never contains any secret (database key, tokens).
- Format: one **plain JSON file** with a format version, shown with a clear warning that the file holds the person's whole financial history unprotected. **There is no passphrase and no encryption of the file, now or planned (owner, 2026-12-26): the feature stays as simple as possible.** The file is readable on any phone because it does not depend on the per-install database key; import writes into the new phone's own encrypted database.
- Simplicity rule: the export is **everything the person has locally and nothing else**: all their categories, budgets and transactions, plus their preferences (month start day, theme colour). No options, no partial export, no merge.
- Import **replaces everything**, all or nothing, behind a confirmation. The file is validated first (version, structure, every transaction points to a category, amounts and dates valid); the load then runs in one database transaction, so a bad file changes nothing.
- The export holds every row on the phone. (Until Google Sheets sync was removed, other people's rows from the Sheet were left out.)
- When household data arrives (Phase 3), the format version is raised, files made by older versions must still import (a test checks it), and the household links (`remoteId`) and project settings become part of the file (next bullet).
- **A backup is the main way to a new phone.** (decided 2026-12-26) The person imports their backup, signs in again, gets the key (section 2.8), and the rest comes from the cloud. It is better than signing in alone (section 2.5), because private transactions come back too. The details below were part of the suggestion the owner agreed to; Phase 3 settles how they are built.
  - The file then also holds the Firebase project settings, the category links and the cloud ids of shared transactions. Without the ids the same transaction would appear twice. It never holds the household key, a password or a session, because it is not encrypted.
  - Shared transactions added after the backup was made are in the cloud but not in the file. They are added back as ordinary, editable transactions, matched by cloud id. A backup made before sharing has no cloud ids, so a transaction is then recognised by its number on the phone and its creation time, which the encrypted part in the cloud also holds. If both sides have a transaction, the newer change wins, by the phone's own time of the change, not by the time it reached the cloud.
  - A restore never deletes a transaction that is in the file. The cloud marks a deleted transaction and one that was only made private in the same way, so acting on that mark could delete a private transaction. The price: a transaction deleted after the backup comes back.
  - Private transactions added after the backup was made are lost, as today.
  - **While the phone is in a household, the app refuses an import** and says what to do: "Reset all data" in Settings, import, then sign in again as on a new phone. (decided 2026-12-26) This is one rule for every backup, also one made in the same household. (*assumed*)
  - **"Reset all data" on a phone in a household** clears the phone: its data, the link to the household, the key and the session. Nothing in the cloud changes and the person stays a member, so it also works for the owner, who cannot leave. The confirmation says that transactions not in a backup, and changes not sent yet, are lost, and it reminds the owner that the six words are needed to come back. (decided 2026-12-26; the texts are settled in Phase 4)
  - **Without a backup:** open the invite or paste the project settings first, then sign in, because a new phone does not know which project to use. (decided 2026-12-26)

### 2.10 Rollout
- **There is no gate on unfinished features.** Household screens are ordinary features, merged to `main` phase by phase, because the owner is currently the only person who installs the app. The owner starts their real household after Phase 7 and uses a test project until then (owner, 2026-12-26). This is revisited before anyone else installs a build. The Phase 1 export is the protection for the owner's own data in the meantime. (decided 2026-12-01)
- **Every phase ends with something testable end to end**, on the CI emulator or on a preview build (the end-to-end slice is listed in each phase). The testing rules below still hold: no test code in any build, no test-only switch.
- **v1 patch release:** after the `v1-baseline` tag, a v1 patch release ships the bug fixes found in Phase 0 (a transaction on the last day of a period missed by Budget Health; the keyboard staying open over the Manage Categories sheet; and the others recorded in the Phase 0 analysis).
- **Platform:** Android only for release one. iOS builds are not verified in CI or on a device, so iOS households are untested and not supported until a later release.

### 2.11 Not in scope
- Google Sheets. **The sync is removed before Phase 3** (owner, 2026-12-26; draft 0.5 kept it through the household release). Reasons: nobody else used the shared spreadsheet, the backup file protects the data, and its tables would have forced workarounds in the data layer. On a phone that updates, no transaction, category or budget is deleted and rows from the Sheet become ordinary rows; the sync's tables and columns are removed (owner, 2026-12-26), so every phone has the same tables. Until the household release there is no sharing at all. A readable CSV export, next to the Phase 1 file, stays a possible follow-up.
- Notifications of any kind. The owner sees a join request the next time they open the app, and there is no "Remind the owner" button. (decided 2026-12-26; Phase 9)
- Google sign-in, currency handling, archiving or merging household categories, private-transaction cloud backup, per-person budgets, ownership transfer, more than one household per phone, iOS households.
- Documentation of the finished feature is written after the app is built (Phase 8).

### 2.12 Stopping and continuing the setup
The setup sends the owner to the Firebase website and takes about 15 minutes, so many people will leave the app halfway. The owner asked for a way to continue where they left off, to be investigated first (2026-12-26). The outcome of the investigation is below. The owner looked at board `O12` and accepted it (2026-12-26); how the app recognises each step is confirmed in Phase 4.

- **What the person sees:** while a setup is unfinished, "Household cloud" in Settings opens "Continue where you left off": the six steps, ticks for what is done, and one button to go on. There is no banner on Ledger, because the budget works as usual in the meantime.
- **The app looks at what is really there instead of trusting a saved step number**, because the person may have changed something in Firebase, or the app may have closed in the middle of a step:

| Step done? | How the app knows |
|---|---|
| 1. Project created, 2. Connected | the project settings are saved on this phone and the check passes |
| 3. Owner account | a signed-in session, or the saved email, which then asks for the password |
| 4. Household key | the key is on this phone and the household document exists in the cloud. The words are shown again if the owner did not reach the end of the step |
| 5. Invite, 6. Categories | small notes saved on this phone. The household already works, so both can also be done later from their own screens |

- **Saved on the phone:** the project settings, what was typed for name and email, and the two notes for steps 5 and 6. The password is never saved.
- **Start over** forgets the project on this phone and deletes nothing in Firebase. From step 4 on there is a household, so the way back is "End the household", not "Start over".
- **A member** who stops halfway comes back to the exact screen: create account, check your email, waiting for approval, or match your categories. No extra screen is needed.
- **A gap this exposed:** between publishing the rules and creating the household there is no owner yet, so the rules must decide who may create the household document. Anyone who knows the project settings could be first. The settings leave the phone only with the invite, after the household exists, so the risk is small, but the Phase 2 rules must cover it.

**What is missing in the project** (boards `O3` and `O11`, decided 2026-12-26: a checklist that says what is missing and how to fix it). Tried on a real project in Phase 2 (2026-12-26, details in `tech/phase-2-spike.md` 3.4). The app checks sign-in first, then the database:

| Check | What the app sees |
|---|---|
| Wrong settings | A wrong key: sign-in says that the key is not valid. The database does not notice it. A wrong project id looks the same as "no database". |
| Email sign-in off | `operation-not-allowed`; Authentication never opened: `configuration-not-found`. |
| No database | "Permission denied on the service": the same code as a refusal by the rules, only the text differs. If the text is not recognised, the app names both causes. |
| Rules not published | A new database in production mode refuses everything, so our rules let anyone read one harmless marker (`setup/rules-v1`, never stored). A refusal there means that the rules are missing. |
| Database left open | Test mode lets anyone read and write. The app also tries a name our rules always refuse. If it can be read, the project is unsafe and the check fails. |

**New rules take up to a few minutes, and old and new answers alternate meanwhile.** The check repeats for some minutes before it reports a problem, and wants the right answers several times in a row before it reports success. The guide tells the owner to choose the database location, which is preset to the United States and cannot be changed later, and to turn off Gemini and Google Analytics.

## 3. Screens (mockups)

| Mockup | Screens | Built in |
|---|---|---|
| Backup and restore | Export, Import with its confirmation (to be drawn, small) | Phase 1 |
| Owner setup | Share your budget, Before you start, Connect project, Create owner account, Save household key, Invite, Choose categories to share, Household (approve a member, Manager rights, Reset key) | Phases 4 and 5 |
| Member joins | Join with code, Create account, Verify email, Waiting for approval, You're in, Match your categories, No-match sheet | Phases 4 and 5 |
| Signing in again | Sign in, Reset password, New phone key entry, Error messages | Phase 4 |
| Member category settings | Manage categories (linked), Link a private category, Unlink a category | Phase 5 |
| Owner category management | Manage categories (owner), Row menu, Edit category form, Delete category, Manager rights | Phase 5 |
| Reset key | First warning, Final confirmation | Phase 4 |

**Drawn on 2026-12-01 (owner decision: all before Phase 2), as sections 7 to 10 of the same canvas:**

| Mockup | Screens | Built in |
|---|---|---|
| Backup and restore | Backup and restore, Export saved, Import: check the file, Import: file rejected | Phase 1 |
| Household views | Ledger Household view, Reports Household income, History All view with read-only rows, read-only transaction details ("History restored on a new phone" is drawn but no longer needed, 2026-12-26) | Phase 7 |
| Sync problems and empty states | Sync problem banner, Banner messages, Empty: nothing shared yet, Empty: nothing linked yet, Empty: no one else yet | Phases 6 and 7 (empty states: Phase 5 and 7) |
| Members leaving or removed | Owner: a member left, Delete their shared transactions, Member: removed notice | Phase 4 |

**Changed and drawn on 2026-12-26 after the owner's review, as sections 11 and 12 of the same canvas:**

| Mockup | Screens | Built in |
|---|---|---|
| A member leaves or deletes their account | Household as a member sees it, Leave the household, Delete my account, Delete my account: confirm | Phase 4 |
| The owner removes someone or ends the household | Remove someone, End the household, End the household: confirm | Phase 4 |

Corrected on the same day: Share your budget, Create owner account, Household (approve a member), both Reset key dialogs, Waiting for approval, You're in, Manager rights, Error messages, Banner messages, and the three screens for members leaving or removed.

**Redrawn or added after the owner's answers, later on 2026-12-26:**

| Mockup | Screens | Built in |
|---|---|---|
| Owner setup | New: Connect: something is missing (`O11`), Continue an unfinished setup (`O12`), Show the household key (`O13`). Redrawn: Connect project, Invite, Household with the check code | Phase 4 |
| Member joins | Redrawn: Join with the invite, Waiting for approval with the check code | Phase 4 |
| Signing in again | Redrawn: New phone, start here (`L3`). New: the owner's six words (`L5`), a member waits for the key (`L6`) | Phase 4 (restoring next to cloud data: Phase 6) |
| End the household | New: delete the Firebase project (`R11`) | Phase 4 |
| Messages | One list with where each message appears (`N2`); `L4` removed | Phases 4 and 6 |

The setup is still six steps. "Import" is now "Add" in Manage categories. The backup screens (section 7 of the canvas) still show the Phase 1 file; they change when the file format does, in Phase 3.

## 4. Phases

Rule for every phase: all automated tests from Phase 0 stay green, coverage of the in-scope code stays at or above 90% line and 90% branch (new code included), every new library passes the licence check, no code change that alters existing behaviour is merged while the required checks are red, and the phase ends with an **end-to-end slice** that runs in CI on the emulator (Maestro, and from Phase 4 against the test-only Firebase project) or, where a flow cannot be automated, a written manual check on a preview build.

**Test isolation (applies to every phase, including Phase 8 releases):** all testing runs on test-only environments (the developer's machine, GitHub Actions runners, the CI Android emulator, from Phase 2 the Firebase emulators, and **one or more Firebase projects used only for tests** (owner, 2026-12-26)). A test project holds made-up people and amounts, never a real household, and is emptied before each run. The app gets its settings the way an owner enters them, so the tested app has no switch and no test code. The key that empties the project and confirms made-up email addresses is a GitHub secret created by the owner; only test scripts under `tests/` use it. No test is ever run on a user's device. No testing library, test helper, test file or end-to-end flow is bundled into any build that leaves CI, `preview` builds included. This is enforced, not assumed: a lint rule forbids app code from importing testing libraries or `tests/`; all tests live under `tests/`, never in `app/` (expo-router would bundle them as routes); `npm run check:bundle` exports the Android bundle and fails if any test-only module is in it; the end-to-end build exists only inside the CI run, is never uploaded as a release artefact and is never installed anywhere but the CI emulator. Test-only behaviour switches in app code (a flag that loads test data, a hidden screen) are not allowed. Details: `docs/v2/tech/phase-0-testing.md` section 3.2.

### Phase 0: safety net and baseline (before any feature code)
Goal: be able to prove that what works today still works.

**Status, 2026-12-01: CLOSED by the owner's decision.** The closing steps at the end of this section are treated as handled by the owner; the `v1-baseline` tag was verified on 2026-12-01: it points at the merge of pull request #16 (`phase-0-testing`) on `main` (the other steps were not verified from the repository). Done and verified: unit, integration and screen tests (38 suites, 997 tests, 99.6% lines and 96.7% branches, green in UTC, America/Los_Angeles and Pacific/Auckland); the coverage gate switched on in `jest.config.js` at 90% lines and 90% branches (proven to fail below it); 11 Maestro flows; the licence check (4 approved build-time exceptions, none shipped); one workflow file `.github/workflows/pipeline.yml` with the jobs `ci` and `e2e`, which passed on GitHub; the exclusion list in `docs/v2/tech/coverage-exclusions.md` (the five styling wrappers confirmed by the owner on 2026-12-01). Real defects found and fixed along the way are recorded in `docs/v2/tech/phase-0-testing.md` and `docs/GOTCHAS.md`.

Scope:
- **Unit and integration tests** with Jest (`jest-expo`) and React Native Testing Library. A test SQLite adapter backed by `better-sqlite3` lets repository and service tests run real SQL in memory. Validated in the technical analysis.
- **Characterisation tests of today's behaviour**, with the known edge cases from `docs/GOTCHAS.md` as test cases:
  - period maths and the month start day (including day 1 and days above 15);
  - transaction validation, summaries and budget health (including a transaction on the last day of a period);
  - category and budget repositories;
  - schema creation, seeding and migration from an older database file;
- **Coverage gate:** all functional and logic code must be covered, with at least **90% line coverage and 90% branch coverage**, measured by Jest and enforced as thresholds in the Jest configuration, so the CI check fails below them. Maestro flows do not count toward the numbers.
  - In scope: `services/`, `database/repositories/`, `database/schema.ts`, `utils/`, `hooks/`, and the logic inside screens and components (calculator keypad, pickers, chart data shaping, filters and toggles).
  - **Boilerplate is detected and excluded**, each exclusion a glob in the Jest configuration with a one-line reason in `docs/v2/tech/coverage-exclusions.md`. Excluded: all Google Sheets code (until it was removed on 2026-12-26), and five presentational styling wrappers (`Card`, `AppInputLabel`, `AppSelectorField`, `AppTextInput`, `SummaryTile`). Not excluded, contrary to the first guess: `app/_layout.tsx`, `database/mockData.ts`, `database/connection.ts`. Line-level ignore comments are allowed only for defensive branches that cannot happen (five today), each with a reason. Logic is never excluded because it is hard to test. It is moved into a testable function or hook instead.
- **End-to-end flows** with Maestro against an Android build: first launch and seeded categories; add, edit and delete a transaction; set a budget and see the health colour; History search and period navigation; Reports toggle and drilldown; Bill Splitter; Manage Categories; changing the month start day.
- **CI, two required checks (GitHub Actions)**, jobs `ci` and `e2e` in one workflow file, on every pull request into `main`:
  - `ci`: lint, type check, licence check, bundle check, e2e-hook check, the Jest suite with the coverage gate, and the suite again in two other time zones. Fast.
  - `e2e`: builds the app, boots an Android emulator and runs the Maestro flows (one automatic retry per flow, with a warning when a flow passed only on the retry). It runs only after `ci` has passed. There is no nightly run. A new push to the same pull request cancels the run in progress. iOS is not covered, because macOS runners cost far more.
- **Licence policy:** every library, in the app and in the tooling, must be free and permissively licensed. Allowed: MIT, MIT-0, ISC, BSD-2-Clause, BSD-3-Clause, 0BSD, Apache-2.0, and data or public-domain licences (CC0, Unlicense, BlueOak, CC-BY for data only). Not allowed: GPL, LGPL, AGPL, SSPL, commercial, or unknown licences. A CI check fails on any dependency outside the allow-list, so a new library cannot slip in. Approved exceptions are listed in `licenses-exceptions.json`, each with a written reason.
- **Baseline documentation:** verify `docs/FUNCTIONAL.md` and `docs/MANUAL_TESTING.md` against the current app, add what changed since 2026-07-18, and record known fixture data with expected totals. A baseline summary is in Appendix A.
- Tag the repository `v1-baseline`.

Exit criteria: suite green on a clean checkout and in CI (done); line and branch coverage of the in-scope code at or above 90% each, with the exclusion list reviewed (done); every item in `docs/GOTCHAS.md` is either covered by a test or listed as not testable; the end-to-end workflow has run green in CI on an emulator for a pull request into `main` (done); both CI checks are set as required in the repository's branch protection; the baseline tag exists. No pull request merges while either check is red.

**Closing steps (Phase 0 is closed by the owner; these were the steps, kept as a record and for the v1 patch release):**
1. Make sure `main` is the default branch and protect it: require `ci` and `e2e`, and require branches to be up to date.
2. Walk through `docs/MANUAL_TESTING.md` on the owner's own device; record the differences in `docs/FUNCTIONAL.md`; record the fixture totals and the one-time manual check that database encryption works. (Claude updates the documents once the owner reports the results.)
3. Merge the pull request into `main`, check the pipeline is green there, then tag `v1-baseline`.
4. Release the v1 patch (section 2.10).

Technical analysis: `docs/v2/tech/phase-0-testing.md`.

### Phase 1: backup and restore (first real feature, before any household work)
Goal: the owner's data can be fully exported and restored, so nothing later can cost them their budget.

Scope (section 2.9):
- Export to a JSON file with a format version: categories, budgets, transactions, month start day and theme; no Sheets configuration, no secrets. Shared through the system share sheet or saved to a folder, whichever the technical analysis finds works on Android.
- Import: pick a file, validate, show what it contains and what it will replace, confirm, then replace everything in one database transaction. A bad or too-new file changes nothing and says why.
- Entry points and wording in Settings, with the unprotected-file warning. Mockups are drawn before the phase starts.
- New libraries (file access, sharing, document picking) must be in the Expo SDK and pass the licence check.

Testing (**owner requirement, 2026-12-26: this feature is tested thoroughly, because it is the only protection for the owner's data**). Nothing in it may be untested, and the Phase 0 coverage gate (90/90) applies to the new code with no exclusions. Required:
- **Round trip, exact.** Export, wipe, import on the baseline fixture and on larger and awkward data sets: the restored database equals the original row for row (every column of categories, budgets, transactions), plus identical totals per category and period, identical settings (month start day, theme). Export of the restored data must equal the first export byte for byte (stable ordering).
- **Data shapes.** Empty database; one row; thousands of transactions; zero, negative and very large amounts; decimals and rounding; unicode, emoji, quotes, commas, newlines and very long text in names and notes; categories with no transactions; transactions in every month, including month-start-day boundaries and time zones (UTC, America/Los_Angeles, Pacific/Auckland, as in Phase 0); budgets for every period type; both income and expense; adopted categories and Sheets-origin rows following the "own rows only" rule.
- **What must not be in the file.** Tests assert that no Sheets configuration, no token, no account email or name and no database key appears anywhere in the file, by searching the whole text.
- **Rejection, no change to the data.** Not JSON; empty file; truncated file; wrong or missing format version; a version newer than the app; a foreign JSON file; missing required fields; wrong types; dangling category references; invalid amounts or dates; duplicate ids; huge file. After every rejection a test compares the whole database with a snapshot taken before the import: nothing changed.
- **All or nothing.** A failure injected at each step of the load (mid-transaction, on the last row, in settings) leaves the database exactly as before.
- **Replace semantics.** Import over a non-empty database leaves none of the old rows behind; ids and auto-increment counters stay consistent so new rows added after the import work.
- **Compatibility.** A file per released format version is kept in the repository as a fixture and must always import (the check that Phase 3 depends on).
- **Interrupted use.** Cancelling the picker, the confirmation or the share sheet changes nothing; running the export twice is safe; an export made while a Sheets sync is running is consistent.
- **Real data.** The owner's own export, restored on the emulator or a second install, with totals compared by hand (exit criterion below).
- **End to end.** A Maestro flow that exports and wipes if the system file dialogs can be driven reliably, otherwise the file hand-over is a written manual check in `MANUAL_TESTING.md` and everything else stays automated (to be decided in the technical analysis).

Exit criteria: the round trip and all the tests above pass in CI; invalid files are rejected with no change to the data; the owner has exported their own real data, restored it on the emulator or a second install, and compared the totals. Phase 2 does not start before that.

Technical analysis: `docs/v2/tech/phase-1-backup.md`.

### Phase 2: Firebase feasibility spike
Goal: decide whether the chosen design works on this app's stack, before anything is built on it.

**Status, 2026-12-26: done, result go,** accepted by the owner the same day. The Firebase Auth SDK and Firestore lite work in a release build; the fallback ladder was not needed. The note is in `docs/v2/tech/phase-2-spike.md` section 8.

Scope (throwaway branch):
- Add the Firebase JS SDK and check `initializeAuth` with persistence on Expo 58 and React Native 0.88, which is a known problem area. Choose the full SDK or the lite one for Firestore.
- **Fallback ladder if it does not work:** first the full Firebase JS SDK with persistence; then the Firebase Auth and Firestore REST APIs called directly with `fetch`; if both fail, stop and bring the design back to the owner for a decision.
- Email and password sign-up, sign-in, sign-out, email verification and token refresh, with the project settings entered at runtime (no rebuild).
- A round trip of encrypted data: six words from the EFF list to a key, AES-GCM with a maintained pure-JS library, random values from `expo-crypto`; wrong-key detection.
- **How the household key reaches a new member** (section 2.8): prove the key pair end to end with two clients: a maintained, permissively licensed pure-JS library for the key exchange, its speed (on the emulator; on real phones in Phase 4, agreed with the owner 2026-12-26), the check code and its length, proof that the key came from the owner, a member's new phone, and rules that let only the person write their public key and only the owner write the encrypted key.
- **What the app can detect about an incomplete project** (section 2.12): wrong settings, email sign-in off, no database, rules not published, database left open to everyone. Each needs its own recognisable result, before and after the owner has an account.
- Who may create the household document while there is no owner yet (section 2.12).
- Deleting the person's own sign-in account from the app. The documentation says it needs a recent sign-in (read 2026-12-26), which fits asking for the password again.
- A first version of the security rules, tested without a device using the Firebase emulator and `@firebase/rules-unit-testing`: owner and manager rights, own-uid writes only, verified email required for join requests, no self-promotion, per-member tombstone watermark, the owner deleting a non-active member's entries, a member leaving by themselves, a removed member locked out except for deleting their own data.
- How the end-to-end tests reach Firebase **without a test-only switch in app code**. **Decided by the owner, 2026-12-26: a test-only Firebase project**, reached through the settings every owner enters anyway. The security rules are still tested on the local Firestore emulator.
- Measure startup and bundle impact on a development build.

Exit criteria: go or no-go note, the SDK variant chosen, a rules draft that passes its tests, the answer on how the end-to-end tests reach Firebase, and a list of anything that changes the design.

Technical analysis: `docs/v2/tech/phase-2-spike.md`.

### Phase 3: local data layer
Goal: the new schema and the building blocks, with no visible change.

Scope:
- Additive migration from [SCHEMA.md](./SCHEMA.md): new columns, new tables, indexes.
- Repositories and services for household, members, household categories, household transactions, cursors.
- The crypto module and a `SyncTransport` abstraction with a Firestore implementation and an in-memory fake used by tests.
- Settings keys and secure storage wrappers for the key and the session.
- The backup format raised to the next version, with the household decision from section 2.9, including the rules for restoring next to cloud data, and no import while in a household.

End-to-end slice: a flow that installs the app as it was before Phase 3, enters data, installs the new app over it and finds all data intact. (A database file cannot be copied in, because it is encrypted per phone.)

Exit criteria: updating the app keeps all data; a v1 backup file still imports; Phase 0 suite green; new modules covered by tests.

Technical analysis: `docs/v2/tech/phase-3-data-layer.md`.

### Phase 4: connecting, joining, roles
Goal: a household exists and people are in it.

Scope: owner setup (project settings with the check for what is missing, account, key generation and storage, the invite as link and QR, rules guide), stopping and continuing the setup (section 2.12), join request with email verification, check code and approval, sending the key to the approved phone, showing the key to the owner behind the screen lock, roles, sign-in and the new-phone screens, removing a member, leaving, deleting an account (section 2.7), ending the household with the steps to delete the Firebase project (section 2.2), the household screen for members, the owner deleting a leaver's shared transactions, key reset with the two-step warning, the "Your name" field, the household screen with Manager rights.

From Phase 2:
- The household code is loaded only when a household exists or is being set up, so it does not slow down the start.
- After the person has clicked the link in the verification email, the app renews the sign-in by itself. Without that, joining stays refused.
- Approving and removing happen in groups of at most ten people, because the rules allow only 20 lookups in one step.
- Making the key from the six words shows progress and is measured on real phones, a cheap one included. More than about ten seconds comes back for a decision.
- The owner confirms their email address during the setup, like members do. (owner, 2026-12-26)
- The rules and their tests start from the files kept in `docs/v2/tech/phase-2/`.

End-to-end slice: against the test-only Firebase project in CI, the app on the emulator creates a household as owner; a scripted second member (a test script using the Firebase client, never shipped) joins, is approved, removed and locked out; reset works. Rules tests cover every role path.

Exit criteria: the slice above is green in CI; two real phones can create and join a household (manual check by the owner on their own devices); rules tests cover every role path.

Technical analysis: `docs/v2/tech/phase-4-membership.md`.

### Phase 5: household categories, budgets, linking
Goal: the shared list exists and every phone is linked to it.

Scope: choose categories to share (owner), household category form and delete, row menu, manager rights, the month start day as a household value, the matching screen and its no-match sheet, link, unlink and relink, Manage categories for members and owners, propagation of deletions, "remote wins" overwrite.

End-to-end slice: the app owner shares categories; the scripted member's phone state converges; deleting a household category turns it private; linking and unlinking never lose a transaction.

Exit criteria: owner edits reach another phone; deleting a household category turns it private everywhere; linking never loses a transaction; household month start day is applied.

Technical analysis: `docs/v2/tech/phase-5-categories-linking.md`.

### Phase 6: transaction sync
Goal: shared spending flows both ways.

Scope: push on change with debouncing; withdraw on delete, recategorise and unlink; backfill when linking, in chunks; pull by member and cursor; per-member tombstones, watermarks and full re-read; the `household_transactions` cache; bringing a member's own shared transactions back on a new phone, editable; what leaves and what stays when a member leaves, and the owner's deletion of a leaver's data on other phones; one banner for sync problems; retry with back-off.

End-to-end slice: two-party scenarios against the test-only Firebase project (the app plus the scripted member): add, edit, delete, link, unlink, remove, offline and back, new phone.

Exit criteria: scenarios converge; going offline and back works; free-quota use measured, including a large backfill.

Technical analysis: `docs/v2/tech/phase-6-transaction-sync.md`.

### Phase 7: budgets and screens
Goal: the people-facing result you described: Bob and Alice see how close they are to the cap.

Scope: Mine and Household views on Dashboard, History and Reports (expense and income), with the small header pill, All as the default on Ledger and Reports, lock marks on other people's transactions and the read-only transaction details screen; budget health and reports counting everyone's spending in linked categories; author names; empty states; sync banner; per-member breakdown on household budgets. ("From Other Users" and the old Mine / All switch went with Google Sheets, before Phase 3.)

End-to-end slice: Maestro flows on both views against a seeded household, with private transactions in it, whose totals match a hand-calculated fixture.

Exit criteria: household totals match the hand-calculated fixture; a private transaction appears only on its owner's phone, counts under All there, and never counts toward a household category; Phase 0 results unchanged for a user with no household.

Technical analysis: `docs/v2/tech/phase-7-budget-screens.md`.

### Phase 8: hardening, release and documentation
Scope: a final run on two real Android devices; a security review, rules finalised and republished in the owner guide with screenshots; upgrade test from a real v1 install; performance check; the complete documentation (functional, technical, gotchas, manual testing, owner guide); and a third-party notices file generated from the dependency tree (including the EFF word list attribution) plus an open-source licences screen in the app, so that the copyright and licence notices of the bundled libraries (MIT, BSD and Apache-2.0 all require them) ship with the app. The household end-to-end flows already run in CI since Phase 4; this phase reviews and extends them.

After the release, when v2 is on both phones of the owner's household: remove the update test (job `old-apk`, flow group `flows (update)`, `scripts/run-update-test.sh`, `.maestro/update/`). Until then it stays unchanged. (owner, 2026-12-26)

Follow-up, separate: add the CSV export.

Technical analysis: `docs/v2/tech/phase-8-release.md`.

### Phase 9: notifications (after the release)
Goal: people learn about something that needs them without opening the app first, for example the owner about a join request. (decided 2026-12-26: a phase of its own, after the household release)

Starts with an investigation, because it may not fit "every household has its own Firebase project". Points to **verify, not assume**:
- Sending a push message normally needs a trusted server, for example Cloud Functions. Does that need a paid Firebase plan? The household promise is a free project with no card.
- The native Firebase setup is normally built into the app for one project. Can one installed app receive messages from a project that is only known at runtime?
- Would a push service pass through the developer's own account? That touches the promise that the developer stores and sees nothing.
- What a message may contain, given that names and emails are the only readable text in the cloud.
- The fallback without push: the app checks in the background now and then and shows a local notification. How reliable is that on Android with battery saving?

Exit criteria of the investigation: a go or no-go note with the cost for a household, brought to the owner before anything is built.

Technical analysis: `docs/v2/tech/phase-9-notifications.md`.

## 5. Open items

**Answered on 2026-12-26 and moved into section 2:** the way to a new phone, how the key reaches a new member, who can show the key, "Import" or "Add", one list of messages, the check of an incomplete project, and what "All" includes.

The owner looked at the redrawn and new screens on 2026-12-26 and found them in order. Nothing is waiting for the owner before Phase 3. Points marked *assumed* are still confirmed in their own phase.

Needing a decision or a drawing, to be settled in the matching technical analysis:
- **Phase 4:** the test-only Firebase project in CI (decided 2026-12-26, section 4): one run at a time per project, the secret for pull requests that do not receive secrets (forks, Dependabot), and what happens when Google is unreachable.
- **Phase 4:** deleting an account (section 2.7): the details marked assumed, and the security rules it needs. (The screens were drawn on 2026-12-26.) Other phones must be able to tell "account deleted" (keep the copies, clear the name and email) from "the owner deleted a leaver's data" (drop the copies), so [SCHEMA.md](./SCHEMA.md) proposes a member status "deleted" (*assumed*). Members' phones must also learn that the household has ended, and say so in their own words, because "The owner removed you" would be wrong. The developer has no access to a household's Firebase project, so the web page can only explain the way in the app and point to the household's owner; check that this satisfies Google Play before a public release.
- **Phase 4:** how other phones learn that the owner deleted a leaver's shared data (assumed: a marker on the member document, and the phones drop that member's cached transactions).
- **Phase 1 and 3:** the backup file details: where the file goes on Android, and whether a Maestro flow can drive the system file dialogs.
- **After Phase 0, owner:** the v1 patch release (section 2.10). Phase 0 itself is closed and the `v1-baseline` tag exists on `main`; the baseline documents were not verified by Claude.
- **Revisit before anyone else installs a build:** the "no gate" rollout (section 2.10).
- Resolved since draft 0.1 and removed from this list: the choice of test tools (validated in Phase 0), the 90% branch coverage of the large screens (reached in Phase 0), where the Firebase settings travel (in the invite), whether the leaver's data stays (yes, with the owner able to delete it), whether the Household view shows income (yes).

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

Changes since the July documentation: Expo and package upgrade to the latest version; keyboard closes when opening the category picker; calculator gained division and multiplication; History has an inline "add a transaction" button; native crash fix for Android; and the fixes made during Phase 0 (see the Phase 0 technical analysis).

Not present today: accounts, a login screen, a data export or import. (Automated tests and CI now exist, since Phase 0.)
