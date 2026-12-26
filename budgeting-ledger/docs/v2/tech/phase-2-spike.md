# Phase 2 technical analysis: Firebase feasibility spike

Status: draft 1.0, 2026-12-26. Belongs to [PLAN.md](../PLAN.md), Phase 2. All steps are done. **Result: go** (section 8), accepted by the owner on 2026-12-26. In short: **Firebase works in a release build on the Android emulator** (section 3.1). Claims marked **(validate)** have not been tried yet. The owner's answers are in section 7.

## 1. What this phase delivers

An answer, go or no-go, to one question: **does the chosen household design work on this app's stack?** Nothing built here ends up in the app. What stays is this document, a security rules draft and the list of design changes.

## 2. Ground rules

| Rule | How it is kept |
|---|---|
| Everything is local and can be thrown away (owner, 2026-12-26) | All trial code is in `D:\firebase-spike`, outside the repository, so it cannot be committed or pushed by accident. The end of the phase is deleting that folder |
| The owner's phone is never touched (owner, 2026-12-26) | Android emulator only. Every `adb` command names the emulator (`-s emulator-5554`). No EAS build, no preview build |
| Nothing can overwrite the real app | The trial is a **separate small app with its own application id**, not a changed Budgeting Ledger. It holds made-up data only |
| No cloud by default | The Firebase emulators run with a `demo-` project. The tool itself then refuses to reach any live service; no account and no sign-in is needed |
| Test isolation (PLAN section 4) | No Firebase or trial code is added to `budgeting-ledger/` in this phase |

## 3. Findings so far (2026-12-26)

| Finding | Evidence | Consequence |
|---|---|---|
| The sign-in and Firestore emulators run on this PC, and start and stop in under 10 seconds | tried | The trial and later CI need no Firebase account |
| `firebase-tools` 16 needs Java 25. The owner had Java 25 (Temurin 25.0.5.1) installed in Windows on 2026-12-26; it comes first on the PATH, and 17 and 21 are still there | tried | The 2.1 test passes with `firebase-tools` 16.0.1 on Java 25. The trial app also builds with Gradle running on Java 25. Budgeting Ledger itself has not been built on it yet. CI already installs Java 25, for Maestro only |
| Versions and licences: `firebase` 13.5.1 and `@firebase/rules-unit-testing` 6.0.0 (Apache-2.0), `firebase-tools` (MIT), `@noble/curves`, `@noble/ciphers`, `@noble/hashes` 2.5 (MIT) | `npm view` | All allowed by the licence policy. Their own dependencies are checked in step 2.8 |
| **The whole joining flow works between two separate clients**: settings given at runtime, sign-up, email verification, join request, approval, key handover, encrypted entry, removal, account deletion | step 2.1, one automated test, 1.4 s, in Node | The design holds on a PC. It says **nothing yet about React Native** |
| After verifying the email, the phone must fetch a new token before the join request is accepted | step 2.1 | The "I've verified my email" button has to refresh the session, not only re-read the account |
| The joining phone can tell that the key came from the owner, with no extra signature: the key is sealed with a secret derived from the owner's private key and the member's public key. A key sealed by anyone else does not open | step 2.1 | The invite must carry the owner's public key (PLAN 2.8 has this as an idea). Reading it only from Firebase would not protect against a swap there |
| The React Native build of `@firebase/auth` needs no AsyncStorage; the storage is handed in | step 2.3 | The session is kept in `expo-secure-store` through a small adapter. Firebase's names contain `:` and `[`, which SecureStore refuses, so the adapter rewrites them. The largest value was 1,205 characters |
| Older Expo versions had the error "Component auth has not been registered yet", caused by how the bundler picks files | [expo#36588](https://github.com/expo/expo/issues/36588), [firebase-js-sdk#8988](https://github.com/firebase/firebase-js-sdk/issues/8988), and one report where a fix worked in development but not in a release build, [firebase-js-sdk#9157](https://github.com/firebase/firebase-js-sdk/issues/9157) | Nothing was found for Expo 58, and step 2.3 did not run into it, in a **release** build and with the default bundler settings |
| Firestore's server address is an ordinary setting (`host`, `ssl`). **The sign-in library's address is fixed in its code**; only `connectAuthEmulator` or a global variable changes it | step 2.1; `apiHost` in the library | The test isolation question is about sign-in, not about the database. See section 5 |

### 3.1 Firebase inside an Android release build (step 2.3)

Trial app with Expo 58.1.5, React Native 0.88.2, Hermes and `firebase` 13.5.1, on the Android emulator, with the project settings arriving through a link.

| Check | Result |
|---|---|
| Sign up; wrong password reported as such | works |
| **Still signed in after the app was stopped and reopened** | works |
| Still signed in when the app opens and the server cannot be reached | works; calls fail after about 2 seconds |
| Firestore **lite**: write, read, 500 writes in one batch, a query, a refused write reported as `permission-denied` | works |
| REST with `fetch`: sign in, read | works, so the fallback exists |
| Firestore **full**, with a live update | **did not finish within 20 seconds, twice.** The cause was not looked into |

**Choice: the Auth SDK plus Firestore lite.** The design pulls when the app opens and pushes on change, so it needs no live updates and no Firestore offline cache. The full version is therefore not needed.

For later phases:
- With no connection, Firestore lite reports the code `unknown` with a "fetch failed" text, not `unavailable`. The app must recognise that for its "offline" message.
- Auth logs a warning about AsyncStorage only when no storage is given to it.
- Hermes has no `crypto.getRandomValues`; `expo-crypto` provides it.

### 3.2 Encryption (step 2.4)

All results are identical to Node's, byte for byte. Times are from the emulator on this PC and say little about a phone.

| Operation | Emulator | Node |
|---|---|---|
| Six words to a key (scrypt, N = 2^15) | 2,926 ms | 66 ms |
| Key pair, both sides | 135 ms | 20 ms |
| Encrypt and decrypt 2,000 transactions | 353 ms | 31 ms |

**The choice** (follows from the calculations below; to be confirmed on real phones in Phase 4):

| What | Setting |
|---|---|
| Six words to a key | scrypt, N = 2^14, r = 8, p = 1 (16 MB of memory), in slices so that the screen keeps working |
| Input | the words in small letters with single spaces; the salt is a fixed label plus the Firebase project id |
| Result | one value, split with HKDF into the **household key** and the **owner's key pair**. Members get only the household key and cannot work back to the key pair or the words |
| Check code | **twelve digits in three groups**, as on the boards, made with the same slow scrypt from the project id, the person's id, the owner's public key (from the invite) and the person's public key (new for every request) |
| Wrong words | noticed at once, because `keyCheck` does not open |
| Encrypted data | AES-GCM, with the document's path as extra checked data, so that Firebase cannot swap two encrypted entries unnoticed. This is new and goes into SCHEMA.md in step 2.8 |

**Why these settings.** One RTX 4090 graphics card tries [7,126 scrypt values a second](https://gist.github.com/Chick3nman/32e662a5bb63bc4f51b847bb422222fd) at N = 2^14, against 22 billion with a plain SHA-256. Average effort to succeed:

| Attack | Plain hash | scrypt, N = 2^14 |
|---|---|---|
| Guess six random words (77.5 bits), one million cards | 2 months | 490,000 years |
| Find a key pair with the same code of 8 digits, one card | under a second | 4 hours |
| The same with **12 digits**, one card | 45 seconds | **4.5 years** |
| The same with 16 digits, one card | 5 days | 44,000 years |

- [OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) asks for five times this work (p = 5) for passwords that people choose. Our words are chosen at random by the phone, so the strength is in the words. A higher N would only make the owner wait longer.
- Twelve digits stop someone who got hold of the owner's Google account. They do not stop an attacker with thousands of cards who swaps the key while the request is waiting: 1,000 cards need about a day and a half. Sixteen digits would, at the price of a code that fewer people compare.
- The words must come from the phone's random generator. The owner must never be able to type words of their own.

**Times for the choice**, on the emulator: 2.0 s in one go, 2.3 to 3.1 s in slices, during which the screen never froze for more than 80 ms. The check code takes 1.5 s. N = 2^15 takes 3.3 s and N = 2^16 takes 6.3 s. A cheap phone may be several times slower, so the screen shows progress. If the real phones in Phase 4 need more than about ten seconds, the setting comes back for a decision.

Six tests cover this: different typing of the same words, other words or projects, wrong words, moved data, the code changing with each of its inputs, and evenly spread digits. The emulator's results equal Node's.

### 3.3 Security rules (step 2.5)

The draft is in [phase-2-firestore.rules](./phase-2-firestore.rules). It covers every line of the list in SCHEMA.md section 3.

- **178 tests, all passing** on the local Firestore emulator, for the owner, a manager, a member, people who left, were removed or deleted their account, a stranger, and someone not signed in.
- **The tests were checked too.** Each condition and permission was weakened, one at a time, 186 times. 176 were noticed by a test. The other ten are double safeguards: another condition refuses the same thing. The first round found missing tests, among them "nobody becomes an active owner before the household exists".

What the rules decide beyond SCHEMA.md, all *assumed* until PLAN and SCHEMA are updated in step 2.8:

| Point | Decision in the draft |
|---|---|
| Who owns a new project | The first person who creates the household, once. The household, the status and the owner's own entry must arrive in one step, and none can ever be deleted |
| New document `household/status` | Holds the key version (`keyVersion`) and `endedAt`. Former members can read it, and nothing else besides their own entry. Their phone can then tell "removed", "key was reset" and "household ended" apart |
| Approval | Only with a join request, and with the same name and email as in it. The owner cannot add or bring back anyone who did not ask |
| Removal | The person's encrypted key is deleted with it, and access stops at once, not when their sign-in expires |
| Key reset | New number, new check and new owner public key together. Members then have to be removed; the owner cannot delete the entries of active members |
| Withdrawing a transaction | The cloud copy must be emptied, not only marked as deleted |
| Clearing out | Own deletion marks only after 90 days, so no phone can miss a deletion |
| Deleting an account | First the entry becomes `deleted` without name and email, then the transactions go, then the sign-in account. If it stops halfway it can be continued |
| Setup check | `setup/rules-v1` can be read by anyone and never holds anything. Refused means that the rules are missing; a later version uses `rules-v2`, so the app can see that the rules are out of date. If any other name can be read, the database was left open |

Follow-ups this exposed:
- **The limit on lookups inside rules is 20 for one step, and the local emulator enforces it.** The same document looked up again is not counted, so uploading 500 or 501 transactions in one step works. Approving people looks up each person's request, plus three shared documents: **17 people in one step pass, 18 are refused**, with a plain `permission-denied`. The app therefore approves in groups of ten or fewer. On the real project 501 transactions and ten people passed; 17 and 18 were not tried there (3.4).
- **Owner on a new phone:** the owner's key pair must survive, or old invites stop working. It is therefore derived from the six words with a separate label (3.2). Members receive the household key, never the words, so they cannot derive it.
- **The owner's email is not verified** in the setup. A typing mistake would only show when the owner needs a password reset. Phase 4 decides whether to add the check.

### 3.4 A real project (step 2.7)

A throwaway project on the free plan, set up through the Firebase website on 2026-12-26 and checked after each stage. The check signs in with an account that does not exist and reads two names, `setup/rules-v1` (allowed) and `setup/must-fail` (refused).

| State of the project | Sign-in answers | Firestore answers |
|---|---|---|
| Wrong key | `auth/api-key-not-valid...` | same as with the right key: **the SDK's reads work with a wrong key** (seen on the open database) |
| Authentication never opened | `auth/configuration-not-found` | - |
| Authentication opened, email sign-in off | `auth/operation-not-allowed` | - |
| Email sign-in on | `auth/invalid-credential` (wrong email or password): correct | - |
| Wrong project id, or no database yet | nothing special; sign-in does not look at the project id | `permission-denied`, "Permission denied **on the service**" |
| Database left open (test mode) | - | both names can be read |
| Our rules published | - | the first name can be read, the second is refused: "Missing or insufficient permissions" |

A database that refuses everything (production mode) was not set up on its own. The new database answered like that until its first rules applied: both names refused, "Missing or insufficient permissions".

What the setup check has to respect:

- **Sign-in is checked first, then Firestore.** Only sign-in notices a wrong key. A wrong project id cannot be told apart from a missing database.
- **The error code is not enough.** "No database" and "refused by the rules" share `permission-denied` and differ only in the message, a text that Google can change. If the message is not recognised, the app has to name both causes.
- **New rules need up to a few minutes, and old and new answers alternate meanwhile.** On the new database our rules were steady about three minutes after publishing. Later changes first showed within seconds, but one still alternated for at least 50 seconds and was steady when measured again after two minutes. The check must repeat for some minutes before it reports a problem, and must see the right answers several times in a row before it reports success.
- **The database location** is preset to the United States and cannot be changed later. The guide has to tell the owner to choose.
- The website offers Gemini and Google Analytics, both on by default; the guide says to turn them off. Backups made by Firebase need the paid plan.

**Large steps on the real project, all accepted** (made-up people and data):

| Step | Time |
|---|---|
| 500, and 501, transactions in one step | about 1.1 s each |
| Four uploads of 500 side by side | 1.1 s |
| Reading 500 new transactions | 0.15 s |
| Approving ten people; removing ten people | about 0.1 s each |
| New key together with ten approvals or ten removals | about 0.1 s each |

A removed member was refused at the next request. The made-up members have no inbox, so for their part the rules were published without the condition "email verified"; it adds no lookup. The complete rules were put back and confirmed afterwards. The limit of 17 people (3.3) was not tried on the real project.

**A real verification email works.** Firebase sent it without any extra setup, and the owner had opened it and clicked the link 13 seconds after sending. Asking to join under the complete rules was refused before the click, still refused after it with the old sign-in, and accepted once the sign-in was renewed. So **the app has to renew the sign-in after the person has clicked the link**, or it looks as if the link did nothing. The test account deleted itself afterwards.

### 3.5 Size, start-up and licences (step 2.8)

Measured in a throwaway copy of Budgeting Ledger itself: the same release build for the Android emulator with only the app code exchanged. The added code is everything the household feature needs from Firebase (sign-in, Firestore lite) and the `@noble` libraries. 66 cold starts in changing order, 22 each, from Android's start request until the splash screen goes.

| Version | App file | Start-up, median (middle half) |
|---|---|---|
| Today | 50.1 MB | 434 ms (420 to 443) |
| Household code loaded at start | 51.1 MB | 457 ms (448 to 467) |
| Household code loaded only when needed | 51.1 MB | 435 ms (425 to 455) |

- **About 1 MB more** in the installed app, about 0.45 MB when compressed. No new Android code.
- **Start-up is not affected if the code is loaded only when a household exists.** Phase 4 does it that way. A real phone is slower, so the 23 ms would be more there.
- **Licences:** `npm run licenses` passes with no new exception: 107 packages are added (Apache-2.0, MIT, BSD-3-Clause, ISC, 0BSD), and no existing package changes its version. Most of them are parts of Firebase that never reach the app. The notices file of Phase 8 has to list the ones that do.
- **Known security warnings** (`npm audit`): the same list with and without the new libraries.

## 4. What the local emulators cannot answer

From the [Auth emulator](https://firebase.google.com/docs/emulator-suite/connect_auth) and [Firestore emulator](https://firebase.google.com/docs/emulator-suite/connect_firestore) documentation and step 2.1:

- **An incomplete project** (PLAN 2.12): wrong settings, email sign-in off, no database, rules not published, database left open. The emulator accepted a made-up API key, so it cannot show what a real project answers.
- **Real emails:** the emulator sends none; it only prints the link.
- **Whether the real service counts lookups like the emulator does** (3.3).
- **Real security of tokens, abuse limits and quotas:** its tokens are unsigned and it does not copy the production limits.

These need a real project (section 7, Q2). Everything else in this phase is local.

## 5. How the end-to-end tests reach Firebase (step 2.6)

**Decided by the owner on 2026-12-26: a Firebase project used only for tests.** Every household enters its own project's settings, so a test enters the test project's settings the same way. The app under test is the app that ships: no switch, no test code, real addresses, encrypted connection.

**Shown on 2026-12-26** with the trial app, a release build on the Android emulator, against the real test project: it received the project's settings the way an invite brings them, signed in, read the household, wrote 500 transactions in one step, was refused by the rules where it should be, and was still signed in after being closed and opened again. No call to an emulator is on that path. **Not shown yet:** the admin key that empties the project and confirms made-up addresses, and a run on GitHub. Both belong to Phase 4.

| Point | Consequence for Phase 4 |
|---|---|
| Email addresses must be verified, and made-up people have no inbox | A test script confirms them with the project's own admin key. The key also empties the project before each run, which the rules forbid to everyone else |
| The admin key is a secret | The owner creates it and stores it on GitHub. It opens only the test project. GitHub does not hand secrets to pull requests from forks, and Dependabot has its own store |
| One project holds one household | One run at a time per project, or a second project |
| Rules change slowly (3.4) | A changed rules draft is published and seen to be steady before the flows start |
| It needs the internet and Google | A failure there must be reported as such, not as a fault of the app |

The rule tests stay on the local Firestore emulator: fast, offline and free of these limits.

Rejected: sending the app's traffic to the emulators outside the app (the CI emulator would have to trust a test certificate; not tried); the server address as a project setting (an altered invite could send a password elsewhere); `connectAuthEmulator` in the app or in a special test build (a switch, or an app that differs from the one that ships).

## 6. Steps

| Step | What | Done when | Real project? |
|---|---|---|---|
| **2.1** | Emulators on this PC; joining flow with two clients in Node | **Done 2026-12-26** | no |
| **2.2** | Java 25 next to the existing versions, `firebase-tools` 16 | **Done 2026-12-26** | no |
| **2.3** | **The main risk.** A small trial app on the Android emulator, release build: sign up, close, reopen, still signed in; read and write Firestore; settings given at runtime | **Done 2026-12-26: go**, with the Auth SDK and Firestore lite (3.1) | no |
| **2.4** | Encryption inside that app: random values, six words to a key, AES-GCM, key pair; times; length of the check code | **Done 2026-12-26** (3.2) | no |
| **2.5** | Security rules draft with a test for every line of the list in SCHEMA.md section 3, allowed and refused | **Done 2026-12-26** (3.3) | no |
| **2.6** | How the end-to-end tests reach Firebase (section 5) | **Done 2026-12-26**: a test-only project, shown with a release build | **yes** |
| **2.7** | A real, throwaway project: the five "incomplete project" checks, a real verification email, the rules from 2.5 published by hand, a batch of 500 transactions and a removal of ten members under them | **Done 2026-12-26** (3.4). "Wrong project" and "no database" look the same | **yes** |
| **2.8** | Size and start-up time with and without Firebase; licences; go or no-go note; PLAN and SCHEMA updated; the tests moved to where Phase 4 can use them | **Done 2026-12-26** (3.5, 8). The throwaway folder is deleted after the owner agrees | no |

**No-go** means: neither the SDK nor the REST calls can keep a session and exchange data in a release build, or the key pair cannot be done safely on the phone.

## 7. The owner's answers (2026-12-26)

| # | Question | Answer |
|---|---|---|
| Q1 | Java 25 on this PC? | Yes, installed in Windows |
| Q2 | May step 2.7 use a real, throwaway Firebase project with made-up data? | Yes. The owner creates it when step 2.7 starts and deletes it afterwards |
| Q3 | PLAN asks for the encryption speed **on a real phone**, which conflicts with keeping the owner's phone out of this phase | Measure on the emulator now, on real phones in Phase 4. PLAN section 4 says so |
| Q4 | How do the end-to-end tests reach Firebase? | A test-only Firebase project (section 5) |

## 8. Go or no-go (2026-12-26)

**Recommendation: go. Accepted by the owner on 2026-12-26.** The chosen design works on this app's stack, and nothing was found that would need a different one. The fallback ladder was not needed.

| Question | Answer |
|---|---|
| Does a sign-in survive closing the app, in a release build? | Yes, also without a connection |
| Which Firebase library? | The Auth SDK with SecureStore, and **Firestore lite**. The full Firestore did not deliver live updates in the trial (cause not investigated) and is not needed |
| Can the household key reach a new member safely? | Yes, end to end with two clients; a swapped or wrong key is noticed |
| Do the security rules hold? | 178 tests, and the main steps on a real project |
| Can the app tell what is missing in a project? | Yes, except that "wrong project" and "no database" look the same |
| What does it cost the app? | About 1 MB, and no start-up time if loaded only when needed |

**Not proven, and where it is proven:**

| Open | When |
|---|---|
| Encryption speed and start-up on real phones, a cheap one included | Phase 4 |
| The key that empties the test project, and a run on GitHub | Phase 4 |
| A session after weeks without use, and a password changed on another phone | Phase 4 |
| 17 or more people in one step on the real project; the app stays at ten | not needed |

**What changes in the design** (PLAN.md and SCHEMA.md are updated):

1. A new cloud document `household/status`, so that former members can learn what happened.
2. The owner's key pair comes from the six words, so old invites keep working after a change of phone. The invite carries the owner's public key.
3. The check code has twelve digits and is slow to compute.
4. Encrypted data is tied to its place in the database.
5. After the click on the verification link, the app renews the sign-in by itself.
6. The setup check looks at sign-in first, repeats for some minutes and wants several right answers in a row.
7. Approving and removing happen in groups of at most ten.
8. The guide has the owner choose the database location and turn off Gemini and Google Analytics.

**One question for Phase 4:** the owner's email address is not verified during the setup. A typing mistake would only show when the owner needs a password reset.

### Files kept for Phase 4

- [phase-2-firestore.rules](./phase-2-firestore.rules): the rules.
- [phase-2/rules.test.mjs](./phase-2/rules.test.mjs): 178 rule tests.
- [phase-2/joining.test.mjs](./phase-2/joining.test.mjs) with [joining.rules](./phase-2/joining.rules): owner and member as two clients; it shows the way, it is not a test of the rules above.
- [phase-2/householdKeys.mjs](./phase-2/householdKeys.mjs) and [its tests](./phase-2/householdKeys.test.mjs): words to keys, check code, encryption.

They are not part of `npm test`, because the app does not have these libraries yet. To run them, copy them with the rules into an empty folder outside the repository, install `firebase@13.5.1`, `firebase-tools@16.0.1`, `@firebase/rules-unit-testing@6.0.0` and the three `@noble` packages (ciphers 2.5.0, curves 2.5.2, hashes 2.5.1), and run `npx firebase emulators:exec --only firestore --project demo-rules "node --test rules.test.mjs"` with `RULES_FILE` naming the rules file and a `firebase.json` that sets the Firestore emulator to port 8080. The joining test also needs `auth` on port 9099, the project `demo-household` and its own rules in `firebase.json`. All of it needs Java 25.
