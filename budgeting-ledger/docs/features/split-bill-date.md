# Feature: choose the date of a split bill

Status: implemented 2026-12-26 (design agreed with the owner the same day). The manual checks below are still to be done.

## Functional description

Every slice of a split bill used to be saved with the moment **Finalize Split** was pressed. This feature lets a person choose the date and time, for example to record yesterday's dinner.

### Behaviour

| # | Rule |
|---|---|
| 1 | Step 1 ("Split Bill") shows the same **Date & Time** field as Add Transaction, in the card under the note |
| 2 | It is preset to the current date and time, taken when the screen opens |
| 3 | Tapping the date opens the system calendar; tapping the time opens the system clock. Changing one keeps the other. Cancelling keeps the value |
| 4 | The chosen value survives moving between step 1 and step 2 |
| 5 | Every slice of the bill gets the same chosen date and time |
| 6 | Leaving the screen discards it; the next split starts at "now" again |
| 7 | Past and future dates are both allowed, as on Add Transaction |
| 8 | The slices count towards the billing period that contains the chosen date (Dashboard, History, Reports, Budgets) |

One small difference from before: if the person leaves the date untouched, the saved time is when the screen was opened, not when Finalize was pressed. This matches Add Transaction, and what is shown is what is saved.

## Technical design

Reuses `components/ui/TransactionDateTimeField.tsx` unchanged. No new component, dependency, schema or service change: `transactionService.addTransactions` already takes a `date` per row.

### Changes in `app/bill-splitter.tsx`

1. Import `TransactionDateTimeField`.
2. Add state next to `note`:

   ```ts
   const [date, setDate] = useState(() => new Date());
   ```

3. In step 1, inside the existing note card, after the note input:

   ```tsx
   <TransactionDateTimeField value={date} onChange={setDate} />
   ```

4. In `handleFinalize`, remove `const today = new Date().toISOString()` and use `date: date.toISOString()` for every row.

### Things to know

- **Keypad and keyboard.** The amount keypad is open when the screen opens, with a backdrop over the rest of the screen, so the field can be used only once the keypad is closed (DONE, or a tap on the backdrop, which drops an unconfirmed amount). After DONE the screen focuses the note, and the open keyboard may cover the field on a small phone. Neither needs a code change unless the manual check shows a problem.
- **Day boundaries.** Dates are stored as UTC and periods are filtered on the UTC calendar date (`GOTCHAS.md`, "Date math"). A time close to midnight can count in the neighbouring day or period. This is existing behaviour, accepted by the owner on 2026-11-29; this feature does not change it.

### Tests

`tests/app/bill-splitter.test.tsx`, with the date picker mocked as in `tests/app/add.test.tsx`:

- The field shows the current date and time on open.
- A chosen date and time are saved on every slice.
- Changing only the date keeps the time.
- Cancelling the picker keeps the value.
- The value survives Continue and Back.

The existing test "saves one expense per split with its category, amount, the note and ..." used to expect the time of the Finalize press; it now expects the time the screen was opened.

### Manual checks

- Split a bill dated in the previous billing period; confirm it shows there and not in the current one.
- After confirming the total, the field is reachable on a small phone, and both pickers open with the keyboard up.
- `.maestro/07-bill-splitter.yaml` still reaches Continue with the taller card. **(validate)**

### Docs updated with it

`FUNCTIONAL.md` (Bill Splitter), `MANUAL_TESTING.md` (Bill Splitter).

