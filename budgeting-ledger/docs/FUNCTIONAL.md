# Functional Documentation

What the app does, from a product/user perspective. For how it's built see [ARCHITECTURE.md](./ARCHITECTURE.md) and [TECHNICAL.md](./TECHNICAL.md); for a per-screen manual verification checklist see [MANUAL_TESTING.md](./MANUAL_TESTING.md).

## What it is

A free, personal budget tracker for iOS and Android. Data lives on the device (no account required, works fully offline). No subscriptions, ads, or telemetry.

## Screens

| Screen | Route | Purpose |
|---|---|---|
| Dashboard | `app/index.tsx` | Home screen — current billing-period balance, income/expense totals, budget health summary widget, recent transactions |
| Add / Edit Transaction | `app/add.tsx` | Create or edit a single income/expense transaction: calculator-style keypad for amount, category picker, date/time field, note (with suggestions from earlier notes in the same category) |
| History | `app/history.tsx` | Browse past billing periods, search by note/amount/category, transactions grouped by date, month navigation |
| Budgets | `app/budgets.tsx` | Set/edit a monthly spending limit per category |
| Budget Health | `app/budget-health.tsx` | Detailed budget-vs-actual per category, with progress bars |
| Reports | `app/reports.tsx` | Donut chart, "All Categories" list, and bar chart trend — all driven by one Expense/Income toggle; tap a category to drill into its transactions for the period |
| Manage Categories | `app/manage-categories.tsx` | Create/edit/delete categories (emoji + name + income/expense) |
| Settings | `app/settings.tsx` | Theme (light/dark), month-start-day configuration, links to category management and backup |
| Backup and Restore | `app/backup.tsx` | Save all data to one file, or replace everything on the phone with such a file (Android) |
| Bill Splitter | `app/bill-splitter.tsx` | Split one bill across multiple categories by percentage or amount, saving each split as its own transaction on a chosen date |

## Core business rules

### Billing periods, not calendar months

A user can set a custom **month-start day** (1–28, default 1) in Settings — e.g. if their pay cycle starts on the 15th. Every "monthly" view (Dashboard, History, Reports, Budgets, Budget Health) computes its period boundaries from this setting rather than the calendar month. History and Reports let the user navigate to a previous/next period; on (re)opening, they anchor to the *current billing period*, not the calendar month — so if today is June 1 and the start day is 15, the period shown is May 15–June 14.

### Budgets

One optional monthly budget per category. Budget Health and the Dashboard widget compare period-to-date spending against the budget and color-code the result (healthy under ~80%, warning at ~80%+, over budget past 100%).

### Reports & category drilldown

Reports has three cards, all driven by a single Expense/Income toggle at the top ("Monthly Spending"):
- A **donut chart** — category breakdown for the period, for whichever type is selected.
- An **"All Categories" list** — spend-vs-budget per category (with a progress bar) when Expenses is selected, since budgets only apply to expenses; income totals per category (no budget/progress bar) when Income is selected.
- A **"Spending Evolution" bar chart** — trend across several periods, with its own category-filter picker that also switches between expense and income categories depending on the toggle; switching the toggle resets the filter back to "All Categories".

Tapping a category in "All Categories" opens a slide-up modal listing every transaction in that category for the period, with the total shown as `+` (income) or `-` (expense) to match.

### Bill Splitter

Lets a user divide one purchase (e.g. a shared grocery run) across multiple categories, either by percentage or by exact amount per slice, then commits each slice as its own transaction. Every slice gets the date and time chosen on the first step, which starts at the moment the screen was opened ([features/split-bill-date.md](./features/split-bill-date.md)).

### Note suggestions

While typing a note on Add / Edit Transaction, up to three earlier notes from the selected category that start with the typed text (ignoring case) are offered in a dropdown under the field, most used first. Tapping one fills the note ([features/note-autocomplete.md](./features/note-autocomplete.md)).

### Backup and restore

Settings > Backup and Restore writes everything the person has on the phone (categories, budgets, transactions, month start day, theme) to one file in a folder they choose, and can read such a file back.

- The file is plain JSON and **not protected**: the screen says so, and advises to keep it private and delete it when it is no longer needed.
- The file never contains anything that unlocks the data on the phone.
- Import checks the whole file first and shows it next to what is on the phone. After "Replace everything" the phone holds exactly what is in the file; there is no merging. If anything is wrong, nothing is changed and the screen says why.
- There are no options, no partial or automatic backups and no password, on purpose.

### Household cloud

Settings > Household cloud. One person sets up a free Firebase project of their own ([HOUSEHOLD_SETUP.md](./HOUSEHOLD_SETUP.md)) and becomes the owner. Until Phase 5 of [v2/PLAN.md](./v2/PLAN.md) it holds only the people: nothing from the budget is shared yet.

- **Invite:** a link or a QR code, which the other phone reads with its own camera. It holds no secret.
- **Joining:** the person makes an account in that project and asks to join. The owner compares a check code of 12 digits and approves. Only then does the other phone get the household key.
- **Key:** six words that only the owner has. They are needed on a new phone of the owner. If they are lost, the owner resets the key and everybody joins again.
- **Roles:** owner, manager, member. Only the owner approves, removes, resets and ends.
- **When sharing ends** (left, removed, key reset, household ended), the person's own categories, budgets and transactions stay on their phone, and a message on the main screens says what happened.
- **New phone:** after a backup is restored, the person signs in and gets the key again.
- **Deleting:** members can delete their account and what they shared. The owner ends the household and then deletes the Firebase project, with the steps on the screen.

### Google Sheets sync (removed)

The app could sync with a Google spreadsheet until December 2026. The first start after the update forgets the Google sign-in and the sync settings. No transaction, category or budget is deleted: rows that came from the Sheet become ordinary, editable rows. The spreadsheet itself stays in Google Drive and no longer changes. Sharing with other people comes back with the household feature ([v2/PLAN.md](./v2/PLAN.md)).

## Baseline totals

Reference numbers for the test data in `tests/support/fixtures/baseline.ts` (40 transactions, December 2023 to March 2024), calculated by hand and checked against the app by `tests/services/baseline.test.ts`. They must stay the same in every version.

| Month starts on | Period | Income | Expenses | Balance |
|---|---|---|---|---|
| 1 | 1 to 31 December 2023 | 3,020.00 | 1,213.25 | 1,806.75 |
| 1 | 1 to 31 January 2024 | 3,000.00 | 1,231.00 | 1,769.00 |
| 1 | 1 to 29 February 2024 | 3,145.50 | 1,286.15 | 1,859.35 |
| 1 | 1 to 31 March 2024 | 3,350.00 | 1,611.50 | 1,738.50 |
| 15 | 15 November to 14 December 2023 | 3,000.00 | 985.70 | 2,014.30 |
| 15 | 15 December 2023 to 14 January 2024 | 3,020.00 | 1,230.55 | 1,789.45 |
| 15 | 15 January to 14 February 2024 | 3,100.00 | 1,271.80 | 1,828.20 |
| 15 | 15 February to 14 March 2024 | 3,145.50 | 1,592.35 | 1,553.15 |
| 15 | 15 March to 14 April 2024 | 250.00 | 261.50 | -11.50 |

Both views add up to 12,515.50 in and 5,341.90 out. The totals per category are in the fixture.

## Screens NOT present

There is no login/account screen, no multi-account switcher, and no onboarding flow beyond the default seeded categories on first launch.
