# Phase 4 technical analysis: connecting, joining, roles

Status: draft 0.2, 2026-12-26. Belongs to [PLAN.md](../PLAN.md), Phase 4, and [SCHEMA.md](../SCHEMA.md). The owner's answers are in section 9; step 4.1 has begun. Claims marked **(validate)** have not been tried and are checked in the step that needs them.

## 1. In short

After Phase 4 a household exists and people are in it: the owner sets it up, others join with an invite, and anybody can leave, be removed, or move to a new phone. **Nothing is shared yet.** Categories follow in Phase 5 and transactions in Phase 6.

The design from Phases 2 and 3 holds. Checking it against the screens, the rules and the libraries turned up seven points that need a change (section 3). The three that matter most:

1. **The invite.** A link that only our app understands is often not clickable in messages, and a QR scanner inside the app brings in Google software that our licence policy does not allow. A small web page solves both, and the app needs no camera.
2. **After a key reset, old invites are useless.** Everyone needs a new one. The screens do not say so yet.
3. **Somebody who was removed cannot delete their shared transactions**, although the plan promises it. One line in the security rules fixes it.

## 2. Findings

| Finding | Evidence | Consequence |
|---|---|---|
| Approving, removing, resetting, ending and deleting work with the rules of today, also as several changes in one step | tried on the local Firestore emulator with 14 made-up people, 2026-12-26 | The rules need only the two changes of 3.3 and 3.4 |
| A removed person may not list their own shared transactions, but may delete them if the ids are known | same trial | A phone that was reset does not know the ids (3.3) |
| Somebody waiting for approval may not read whether the household has ended | same trial | They would wait forever (3.4) |
| `expo-camera` brings the QR scanner from Google's ML Kit. Its licence is the "ML Kit Terms of Service", which is not an open-source licence | the library's `build.gradle` and Google's package files | Against the licence policy. `npm run licenses` would not notice, because it sees npm packages only |
| Gmail and other apps often do not make links with an app's own scheme (`budgetingledger://`) clickable | several developer reports, not tried by us | An invite sent as a message would be dead text (3.1) |
| An invite has about 210 characters. Its QR code has 55 x 55 to 59 x 59 squares | measured with a made-up project | Easy to scan from a phone screen |
| Changing the password signs the person out on their other phones | Firebase documentation | Such a phone shows "Welcome back" and asks for the password. Nothing on the phone is lost |
| Free plan: 1,000 verification emails and 150 password emails a day, 100 new accounts an hour from one internet address | Firebase documentation | Far above what a household or our tests need |
| The owner of a Firebase project can export the scrambled passwords of its accounts | Firebase's own tool has a command for it (from memory, not tried) | "The owner never sees your password" stays true, but the screen adds: use one you use nowhere else |
| GitHub gives no secrets to pull requests from forks or from Dependabot | GitHub documentation | Those pull requests cannot run the household flow (section 7) |

## 3. What has to change in the plan

### 3.1 The invite goes through a small web page
**What the owner wants (2026-12-26):** one phone shows the QR code, the other reads it with the phone's own camera, and the link opens Budgeting Ledger to join the household.

The invite becomes an ordinary web link to a page on GitHub Pages, for example `https://teodorstrut.github.io/budgeting-app/join/#...`. The page has one button, "Open in Budgeting Ledger", and says what to do if the app is not installed.

- The link can be tapped in every messenger, and **the phone's own camera** can read the QR code. The app needs no scanner, no camera permission and no Google software.
- The household's settings stand after the `#`. A browser does not send that part to the server, so GitHub never receives it.
- "Paste an invite link instead" stays, for a phone whose camera does not read QR codes.
- The page has to stay online and be as trustworthy as the app: whoever could change it could send people to another project. It lives in the same repository, so the same protection applies.
- The same address can later hold the privacy policy and the page about deleting an account that Google Play asks for.

- **Straight into the app, without the button:** Android can open a web link directly in an app ("App Links"). For that, a small file with the app's signature must stand at the top of the web address, which on GitHub needs a second repository named `teodorstrut.github.io`. Step 4.3 tries it. The page with the button stays for phones where it does not work, and for people without the app.

Board `M1` changes: no camera picture, one sentence instead. After the link has opened the app, the person still creates an account and the owner approves them. **(validate)** Both ways into the app, on Android.

### 3.2 After a key reset everyone needs a new invite
The invite carries the owner's public key, which proves that the household key really comes from the owner. That key is made from the six words, so new words mean a new public key. A phone that joins again with the old one would refuse the new household key, and the check codes would not match.

**Change:** after a reset the owner lands on "Invite your household". "Join again" on the other phones opens the join screen and says that a new invite is needed.

### 3.3 Reading one's own shared transactions after leaving
**Change in the rules:** people may always read their own transactions. Everybody else's stay closed. Tried: it works, and nothing else opens up.

### 3.4 Somebody who waits must learn that the household ended or that the owner declined
**Change in the rules:** everyone who is signed in may read `household/status`. It holds only the number of the key and the time of the end. If the request is gone and there is no approval, the waiting screen says "The owner didn't accept your request" and offers to ask again. The boards have no text for this yet.

### 3.5 An unfinished setup is kept outside the household table
The table knows no status for "being set up" or "waiting", and adding one is awkward.

**Change:** until the household is real, everything typed so far is one entry in `settings` (project settings, name, email, owner or member, steps 5 and 6 done). "Reset all data" keeps the settings, so it has to delete this entry as well. The row in `household` is created only when the household exists or the owner has approved. No table changes, and the budget works as if nothing had started. The password is never kept.

### 3.6 Long actions can stop halfway
A reset, ending the household, deleting an account and deleting a leaver's transactions each take several steps in the cloud, and the app may be closed in between.

**Change:** the phone notes which action it started and clears the note at the end. Every step can be repeated without harm, so the app offers "Finish" the next time. The order of the steps is fixed (section 5).

### 3.7 Deleting the account before being approved
Somebody who created an account but was never approved has a sign-in and a request in the cloud, and no way to delete them. **Change:** the waiting screen also offers "Delete my account".

## 4. The parts

| Part | What it does |
|---|---|
| Connection | Turns the project settings into a sign-in and a database connection. Keeps the sign-in as one value in secure storage |
| Setup check | Asks sign-in first, then the database, and repeats for some minutes, because new rules take that long. Names what is missing (PLAN.md 2.12) |
| Household actions | Create, ask, approve, decline, remove, change role, leave, reset, end, delete. Next to `SyncTransport`, in `householdActions.ts`, with a version in memory for tests |
| Invite | Writes and reads the link, and refuses anything that does not look right |
| "Stop sharing on this phone" | One function for removed, left, ended and reset: own data stays, everything of the household goes. It exists since Phase 3 (`householdRepository.forget`) |
| Look at the household | When the app opens, and on the household screen: am I still a member, was the key reset, did it end, is somebody asking? It runs after the first screen is there and never blocks it |
| Rules in the app | The app holds the text of `firestore.rules` for "Copy rules". A test compares the two, so they cannot drift apart |

**New libraries (all MIT):** `expo-clipboard` (copy the six words and the rules) and a small one without dependencies that calculates the QR code (`uqr`, 28 KB; drawn with the `react-native-svg` we already have). Sharing the invite needs none.

**Every action here needs the internet.** Without it the app says so and changes nothing. Nothing is queued.

### What is built from the boards
All boards of Phase 4, with these limits:
- The setup shows **five** steps until Phase 5 adds "Choose what to share". "Set up my categories" and "Match your categories" come with Phase 5 too.
- The banners that need the person ("You were removed", "The household has ended", "The household key was reset", "This phone needs the household key", "The household can't be found") come now. Those about syncing come in Phase 6.
- The number of transactions on `R1` and `R7` is counted in the cloud and is 0 for now.

### Small changes to the boards (assumed, unless the owner objects)
| Board | Change | Why |
|---|---|---|
| `O5` | No "Password manager" button, only "Copy" | Android has no general way to hand text to a password manager |
| `L2` | "If there is an account for this address, we sent a link" | Firebase does not reveal whether an address has an account |
| `M2` | "Use a password you don't use anywhere else" | See section 2 |
| `L6`, and after `L5` | "Use only this phone from now on. Reset the app on the old one" | Two phones of one person would overwrite each other's changes |
| "Reset all data" in Settings | In a household it adds: "This clears this phone only. You stay in the household and sign in again afterwards." The owner also reads: "You need your six words." | The reset clears the key and the sign-in |
| `R3`, `M1` | "Join a household again" always starts at the join screen | One way instead of two |

## 5. The order of the long actions

| Action | Order | If it stops halfway |
|---|---|---|
| Create the household | save the six words on the phone; create the household in one step; show the words | the words are still there and are shown again |
| Approve | encrypt the key for that phone; entry and end of the request in one step | nothing happened, approve again |
| Reset the key | new words on the phone; new key number in the cloud; remove everybody, at most ten in one step; delete all transactions and categories; new invite | "Finish the reset" |
| End the household | mark it as ended; remove everybody; delete all transactions and categories; forget the household on this phone, except for the project's name for the steps on `R11` | "Finish" |
| Leave | mark as left; stop sharing on this phone | the phone notices at the next start |
| Delete my account | ask for the password; mark as deleted, without name and email; delete the own transactions; delete the sign-in; stop sharing on this phone | "Finish"; the sign-in goes last, because without it nothing else can be deleted |
| Delete a leaver's transactions | delete them; note the time in the person's entry, so that other phones drop their copies | "Finish"; the time is noted last |

If the connection breaks after a household was created or a reset has begun, the phone sends the same again: the rules accept the same key a second time and refuse another one (tested, step 4.1).

A project can hold **one** household, ever: the rules do not allow a second one after the end. Starting again needs a new Firebase project, and the screens say so.

For the reset and the end, deleting has to come **after** removing: the rules do not let the owner delete the transactions of somebody who is still a member (tried).

## 6. Safety

- Everything in an invite is treated as unknown text. The screen shows the project's name before anybody creates an account.
- The check code is calculated on both phones and shown in the same three groups. Comparing it is asked for, not forced (PLAN.md 2.8).
- The six words are shown during the setup, and later to the owner with "Show key". The app never asks for the screen lock (owner, 2026-12-26), so whoever holds the owner's unlocked phone can read them. Screenshots are not blocked (*assumed*).
- Nothing about the household is written to a log: no key, no email, no project settings.
- The household code is loaded only when a household exists or is being set up. The existing test checks this.

## 7. Tests

- **Unit and screen tests** as always, 90/90 with no exclusion for the new code.
- **Rules and household actions** on the local Firestore emulator, as in Phase 3. The sign-in is added with the local sign-in emulator.
- **The end-to-end flow** runs on GitHub against the test-only project. A script empties the project, and then the app and a scripted second person take turns: the app creates the household, the person asks, the app approves, the person can read, the app removes them, the person is locked out, the app resets the key. The script uses its own encryption code from Phase 2, so the app is not only compared with itself.
- **The admin key** is a GitHub secret that the owner creates in step 4.10; the steps are written then. It is only used by scripts under `tests/`. The scripts also publish the rules when they changed, and wait until the answers are steady.
- **One run at a time**, because there is one project. GitHub keeps only one run waiting. With three at once, the one in the middle is cancelled and has to be started again.
- **Forks and Dependabot** get no secrets, so the household flow is skipped there, with a visible note. All other checks still run.
- **If Google cannot be reached**, the flow fails and says so. It is not skipped silently.

**Only by hand:** two real phones; how long the six words and the check code take there (more than about ten seconds comes back for a decision); a session after weeks without use; the link to the project's settings in the Firebase console; the link in a real message.

## 8. Steps

| Step | Content | Done when |
|---|---|---|
| 4.1 | The two rule changes; the household actions in memory and for Firestore | every role is tested for every action; the same tests pass on the emulator |
| 4.2 | Connection, sign-in, setup check | each missing part of a project has its own answer; the sign-in survives closing the app |
| 4.3 | Invite: link, QR code, web page | a link made by the app opens the join screen; damaged links are refused |
| 4.4 | Setup of the owner, stopping and continuing | leaving after every step and coming back continues at the right place |
| 4.5 | Joining: account, email, waiting, declined, joined | the same for a member |
| 4.6 | Household screen: approve, decline, manager rights, show the key, the member's view | only the owner sees the owner's buttons |
| 4.7 | Remove, leave, stop sharing, the messages when the app opens | own data is the same before and after, row for row |
| 4.8 | Sign in again, forgotten password, new phone with and without a backup | owner and member get the key back |
| 4.9 | Reset the key, end the household, delete the account, delete a leaver's transactions | stopping after every step can be finished later |
| 4.10 | The end-to-end flow on GitHub | green, also twice in a row |
| 4.11 | Two real phones, documents, closing note | the owner has created and joined a household |

**Suggested pull requests:** 4.1 to 4.3 (nothing visible), 4.4 to 4.6, 4.7 to 4.9, then 4.10 and 4.11. "Household cloud" appears in Settings with the third one, so that nobody can create a household that the app cannot end yet.

### Risks

| Risk | Protection |
|---|---|
| The largest phase so far: about 35 screens and dialogs | Small steps; one shared layout for the setup and one for the dialogs |
| A change in Phase 5 to 7 makes an early household unusable | No real household before Phase 7 is done (owner, 2026-12-26) |
| The test project is unreachable or busy and blocks a merge | One automatic repeat, a clear message, and starting it again by hand |
| Own data is touched when sharing stops | Compared row for row in the tests of 4.7 |
| The web page disappears | Pasting the link into the app still works |

### Not in Phase 4
Google Play: an app with accounts needs a way to delete them in the app (4.9) and a web page to ask for it. Google's help page expects that people can **request** it there. We cannot reach a household's project, so whether explaining the way in the app is enough stays open until before a public release (Phase 8).

## 9. The owner's answers (2026-12-26)

1. **The invite:** a QR code on one phone, read with the other phone's own camera; the link opens the app. So the web page is built, and the direct way into the app is tried (3.1).
2. **The owner confirms their email address during the setup:** yes, with the same "Check your email" screen that members get.
3. **The screen lock:** the app never asks for it. "Show key" shows the six words directly, on every phone. This replaces the earlier decision (PLAN.md 2.8).
4. **The real household starts after Phase 7.** Until then a test project is used, also on the two phones.

The owner will update their own phone later, so Phase 3 stays open meanwhile. Phase 4 does not depend on it.

## 10. Progress

**Step 4.1, done 2026-12-26.** The two rule changes (3.3, 3.4) and all household actions. One set of tests runs against the version in memory and against the real one with our rules on the local Firestore emulator. Three faults put in on purpose were all noticed.
- Creating the household and starting a reset can be repeated safely with the same key (section 5).
- Approving somebody again keeps the notes about their deleted transactions, so other phones still find out.

**Step 4.2, done 2026-12-26.** `connection.ts` (sign-in and database of one Firebase project), `sessionStorage.ts` (the sign-in as one value in secure storage), `projectSettings.ts` (reads what was copied from the Firebase website) and `setupCheck.ts` (what a project still needs). `npm run test:firestore` now also starts the sign-in emulator, on port 9099.
- The emulator tests use the build of the sign-in library that the phone uses. Jest would take the one for Node, which cannot keep the sign-in.
- The setup check asks three times in a row before it says that the rules are published, because old and new rules answer in turns for some minutes.

**Step 4.3, done 2026-12-26.** The invite link (`invite.ts`), the QR code and the web page in `docs/join/` of the repository. The link itself and the button on the page both open the join screen.
- The page is only online after the owner switches on GitHub Pages for the `docs` folder of `main`.
- Opening the app without the button also needs `assetlinks.json` in a second repository, `teodorstrut.github.io` (section 3.1). The app is prepared for it.

**Step 4.4, done 2026-12-26.** The owner's setup (`app/household/`, `components/household/OwnerSetup.tsx`), the way back into it, and the setup guide (`docs/HOUSEHOLD_SETUP.md`). The tests close the screen after every step and come back.
- A household that was created although the answer got lost is recognised by its key check: the phone holds the words before the cloud hears of them. The key check cannot simply be sent again, because it is encrypted differently each time.
- While only the rules are missing, the app looks again every ten seconds for three minutes.
- `HOUSEHOLD_SETUP.md` was written from the notes of Phase 2. **(validate)** Follow it once on a new project, and see whether the links into the Firebase website open the right pages.

**Step 4.5, done 2026-12-26.** Joining (`app/join.tsx`, `MemberSteps.tsx`, `joinFlow.ts`): from the link or pasted text to "You're in". Also the owner on a new phone with the six words (`WordsStep.tsx`).
- The waiting screen looks once when it opens. The phone keeps the check code, so it is there without the internet.
- A household key that did not come from the owner in the invite, or that does not open the household, is refused. The screen then asks for a new invite.
- A phone restored from a backup keeps its links to the shared data, unless the owner's public key has changed since, which means the key was reset.

**Step 4.6, done 2026-12-26.** The household screen (`HouseholdView.tsx`): requests with the check code, approve and decline, manager rights, showing the key, inviting again, and the view of a member. `lookFlow.ts` asks the cloud how things stand, each time the screen opens.
- Somebody with a new phone keeps their role when approved again. Somebody who was removed comes back as an ordinary member.
- The boards show "Joined 3 weeks ago". The cloud keeps only the time of the last change, so the screen shows the role alone for members, and the time only for people who left.

**Step 4.7, done 2026-12-26.** Removing somebody, leaving, and what a phone does when it learns that sharing is over: removed, key reset, household ended, project gone. The app looks once after its start and shows one banner on Ledger, History, Reports and Budget.
- The tests compare the person's own categories, budgets and transactions before and after, row for row.
- The phone keeps the project's settings and the sign-in after the end, because the person may still want to delete their account. "Set up my own household" clears them.
- A project that can't be found changes nothing by itself. Only the person ends the sharing then, because the reason could also be a mistake that the owner repairs.
- Two banners that the boards do not have: somebody is waiting for the owner's answer, and "You're signed out".

**Step 4.8, done 2026-12-26.** Signing in again, a phone restored from a backup, and a phone whose key is missing or wrong (`signInAgainFlow.ts`). The owner types the six words, everybody else asks the owner once more.
- Only the account that the links on the phone belong to can sign in. With another one, everything linked would be shared a second time.
- A phone notes that it is waiting only after the cloud has the request. Before, a lost connection also lost the message about it.
- Somebody who was removed in the meantime asks to join under their email, because only members may read the names.

**Step 4.9, done 2026-12-26.** A new key, the end of the household with the steps for the Firebase project, deleting the account, deleting what somebody who left had shared (`longFlow.ts`), and the entry in Settings.
- The tests break off every action before and after each step in the cloud. Each then finishes from the household screen.
- Not in the plan: a half-finished action can also be forgotten on this phone, after a question. Otherwise a deleted project or account would leave the phone on "Finish" for good.
- Deleting the account works without signing in first, because the password is asked for anyway.
- If two phones of the owner reset the key at the same time, the faster one wins. The other one asks for the new words and deletes nothing.
- "Reset all data" says in a household that it clears only this phone, and tells the owner that they need the six words.

**Tried in a release build on the local emulator, 2026-12-26.** Settings entry, start, setup steps 1 and 2, an invite link that opens the closed app, a pasted invite, the account step with the keyboard, light and dark theme. With a made-up project Google refuses, and the app explains it, so the sign-in library works in the finished app. The flows 01, 09, 11 and 12 still pass.
- Not tried on a device: everything after the sign-in (six words, QR code, approval, reset, end). It needs a real project, so it is part of steps 4.10 and 4.11. Until then it is covered by the tests in Jest and on the Firebase emulator.
- After "Copy the security rules", Android's own "copied" bubble covers the button below for a few seconds.
- In the light theme the clock and icons at the top of the phone were white on white, on every screen and since before Phase 4. Fixed on 2026-12-27 in `app/_layout.tsx`.
