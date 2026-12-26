/**
 * The baseline dataset (docs/v2/tech/phase-0-testing.md 4.4, phase-1-backup.md 8.3): seven categories,
 * three budgets and 40 transactions from December 2023 to March 2024, so it crosses a new year and a
 * 29 February. Transactions sit at 00:00, 12:00 and 23:59:59.999 on the first and last day of the
 * periods, for month start day 1 and for 15.
 *
 * THE TOTALS BELOW ARE CALCULATED BY HAND, never by running the app's code: they are the oracle.
 * If a test disagrees with them, suspect the code first. The same numbers are in docs/FUNCTIONAL.md.
 *
 * How they were reached: every month is split in days 1 to 14 ("first part") and day 15 to the end
 * ("second part"). A calendar month is its own two parts; a period that starts on the 15th is the
 * second part of one month plus the first part of the next.
 *
 *              expenses                                                        income
 *   Dec 1-14   900 + 54.20 + 31.50                               =  985.70     3000
 *   Dec 15-31  80.30 + 25 + 61.75 + 45 + 15.50                   =  227.55     20
 *   Jan 1-14   900 + 62.40 + 18.60 + 22                          = 1003.00     3000
 *   Jan 15-31  70.25 + 97.10 + 10 + 38.50 + 12.15                =  228.00     0
 *   Feb 1-14   900 + 48.90 + 85 + 9.90                           = 1043.80     3100
 *   Feb 15-29  101.35 + 66 + 0.01 + 74.99                        =  242.35     45.50
 *   Mar 1-14   950 + 210.45 + 189.55                             = 1350.00     3100
 *   Mar 15-31  60 + 90.20 + 58.30 + 33.33 + 19.67                =  261.50     250
 */
import db from '@/database/connection';

type Type = 'income' | 'expense';

export const GROCERIES = 1;
export const RENT = 2;
export const UTILITIES = 3;
export const DINING = 4;
export const TRANSPORT = 5;
export const SALARY = 6;
export const REFUNDS = 7;

export const baselineCategories: { id: number; emoji: string | null; name: string; type: Type }[] = [
  { id: GROCERIES, emoji: '🍎', name: 'Groceries', type: 'expense' },
  { id: RENT, emoji: '🏠', name: 'Rent', type: 'expense' },
  { id: UTILITIES, emoji: '💡', name: 'Utilities', type: 'expense' },
  { id: DINING, emoji: '🍽️', name: 'Dining Out', type: 'expense' },
  { id: TRANSPORT, emoji: '🚗', name: 'Transport', type: 'expense' },
  { id: SALARY, emoji: '💼', name: 'Salary', type: 'income' },
  { id: REFUNDS, emoji: null, name: 'Refunds', type: 'income' },
];

export const baselineBudgets = [
  { categoryId: GROCERIES, amount: 400 },
  { categoryId: DINING, amount: 150 },
  { categoryId: TRANSPORT, amount: 80.5 },
];

type Row = [id: number, date: string, type: Type, categoryId: number | null, amount: number, note: string | null];

const rows: Row[] = [
  // December 2023
  [1, '2023-12-01T00:00:00.000Z', 'income', SALARY, 3000, 'December salary'],
  [2, '2023-12-01T12:00:00.000Z', 'expense', RENT, 900, 'Rent'],
  [3, '2023-12-05T12:00:00.000Z', 'expense', GROCERIES, 54.2, 'Weekly shop'],
  [4, '2023-12-14T23:59:59.999Z', 'expense', DINING, 31.5, 'Pizza "Da Mario", late'],
  [5, '2023-12-15T00:00:00.000Z', 'expense', GROCERIES, 80.3, null],
  [6, '2023-12-20T12:00:00.000Z', 'expense', TRANSPORT, 25, 'Train'],
  [7, '2023-12-24T12:00:00.000Z', 'expense', UTILITIES, 61.75, 'Electricity'],
  [8, '2023-12-28', 'income', REFUNDS, 20, 'Returned a gift'],
  [9, '2023-12-31T12:00:00.000Z', 'expense', DINING, 45, 'New Year 🎉'],
  [10, '2023-12-31T23:59:59.999Z', 'expense', GROCERIES, 15.5, 'Last minute'],
  // January 2024
  [11, '2024-01-01T00:00:00.000Z', 'income', SALARY, 3000, 'January salary'],
  [12, '2024-01-01T12:00:00.000Z', 'expense', RENT, 900, 'Rent'],
  [13, '2024-01-06T12:00:00.000Z', 'expense', GROCERIES, 62.4, 'Weekly shop'],
  [14, '2024-01-10T12:00:00.000Z', 'expense', TRANSPORT, 18.6, 'Bus pass'],
  [15, '2024-01-14T23:59:59.999Z', 'expense', DINING, 22, 'Sushi'],
  [16, '2024-01-15T00:00:00.000Z', 'expense', UTILITIES, 70.25, 'Heating'],
  [17, '2024-01-20T12:00:00.000Z', 'expense', GROCERIES, 97.1, 'Weekly shop'],
  [18, '2024-01-22T12:00:00.000Z', 'expense', null, 10, 'No category'],
  [19, '2024-01-31T12:00:00.000Z', 'expense', DINING, 38.5, null],
  [20, '2024-01-31T23:59:59.999Z', 'expense', TRANSPORT, 12.15, 'Taxi'],
  // February 2024 (leap year)
  [21, '2024-02-01T00:00:00.000Z', 'income', SALARY, 3100, 'February salary'],
  [22, '2024-02-01T12:00:00.000Z', 'expense', RENT, 900, 'Rent'],
  [23, '2024-02-03T12:00:00.000Z', 'expense', GROCERIES, 48.9, 'Weekly shop'],
  [24, '2024-02-14T12:00:00.000Z', 'expense', DINING, 85, 'Valentine’s dinner'],
  [25, '2024-02-14T23:59:59.999Z', 'expense', TRANSPORT, 9.9, 'Night bus'],
  [26, '2024-02-15T00:00:00.000Z', 'expense', GROCERIES, 101.35, 'Big shop'],
  [27, '2024-02-18T12:00:00.000Z', 'expense', UTILITIES, 66, 'Heating'],
  [28, '2024-02-25T12:00:00.000Z', 'income', REFUNDS, 45.5, 'Tax refund'],
  [29, '2024-02-29T00:00:00.000Z', 'expense', GROCERIES, 0.01, 'One cent'],
  [30, '2024-02-29T23:59:59.999Z', 'expense', DINING, 74.99, 'Leap day'],
  // March 2024
  [31, '2024-03-01T00:00:00.000Z', 'income', SALARY, 3100, 'March salary'],
  [32, '2024-03-01T12:00:00.000Z', 'expense', RENT, 950, 'Rent, new price'],
  [33, '2024-03-04T12:00:00.000Z', 'expense', GROCERIES, 210.45, 'Party'],
  [34, '2024-03-14T23:59:59.999Z', 'expense', GROCERIES, 189.55, 'Weekly shop\nand cleaning'],
  [35, '2024-03-15T00:00:00.000Z', 'expense', DINING, 60, 'Brunch'],
  [36, '2024-03-17T12:00:00.000Z', 'expense', TRANSPORT, 90.2, 'Car service'],
  [37, '2024-03-20T12:00:00.000Z', 'expense', UTILITIES, 58.3, 'Water'],
  [38, '2024-03-21T12:00:00.000Z', 'income', null, 250, 'Sold the old bike'],
  [39, '2024-03-31T12:00:00.000Z', 'expense', GROCERIES, 33.33, 'Weekly shop'],
  [40, '2024-03-31T23:59:59.999Z', 'expense', DINING, 19.67, 'Ice cream'],
];

/** Both timestamp forms the app has stored over time, and NULL: a backup must keep each as it is. */
const timestamps = (id: number, date: string): [string | null, string | null] => {
  const day = date.slice(0, 10);
  if (id === 18) return [null, null];
  if (id % 5 === 0) return [`${day} 08:15:30`, `${day} 08:15:30`]; // SQLite's CURRENT_TIMESTAMP
  return [`${day}T08:15:30.123Z`, `${day}T09:45:00.456Z`];
};

export const baselineTransactions = rows.map(([id, date, type, categoryId, amount, note]) => {
  const [createdAt, updatedAt] = timestamps(id, date);
  return { id, amount, type, categoryId, note, date, createdAt, updatedAt };
});

export interface PeriodTotals {
  start: string;
  end: string;
  income: number;
  expenses: number;
  balance: number;
  /** Expenses per category id. The uncategorised 10.00 of 22 January is in `expenses` only. */
  byCategory: Record<number, number>;
}

/** Hand-calculated, see the top of the file. */
export const baselineTotals: Record<1 | 15, PeriodTotals[]> = {
  1: [
    // 3000 + 20; 985.70 + 227.55. Groceries 54.20 + 80.30 + 15.50, Dining 31.50 + 45
    { start: '2023-12-01', end: '2023-12-31', income: 3020, expenses: 1213.25, balance: 1806.75,
      byCategory: { [GROCERIES]: 150, [RENT]: 900, [UTILITIES]: 61.75, [DINING]: 76.5, [TRANSPORT]: 25 } },
    // 1003 + 228. Groceries 62.40 + 97.10, Dining 22 + 38.50, Transport 18.60 + 12.15
    { start: '2024-01-01', end: '2024-01-31', income: 3000, expenses: 1231, balance: 1769,
      byCategory: { [GROCERIES]: 159.5, [RENT]: 900, [UTILITIES]: 70.25, [DINING]: 60.5, [TRANSPORT]: 30.75 } },
    // 3100 + 45.50; 1043.80 + 242.35. Groceries 48.90 + 101.35 + 0.01, Dining 85 + 74.99
    { start: '2024-02-01', end: '2024-02-29', income: 3145.5, expenses: 1286.15, balance: 1859.35,
      byCategory: { [GROCERIES]: 150.26, [RENT]: 900, [UTILITIES]: 66, [DINING]: 159.99, [TRANSPORT]: 9.9 } },
    // 3100 + 250; 1350 + 261.50. Groceries 210.45 + 189.55 + 33.33, Dining 60 + 19.67
    { start: '2024-03-01', end: '2024-03-31', income: 3350, expenses: 1611.5, balance: 1738.5,
      byCategory: { [GROCERIES]: 433.33, [RENT]: 950, [UTILITIES]: 58.3, [DINING]: 79.67, [TRANSPORT]: 90.2 } },
  ],
  15: [
    // December, first part only
    { start: '2023-11-15', end: '2023-12-14', income: 3000, expenses: 985.7, balance: 2014.3,
      byCategory: { [GROCERIES]: 54.2, [RENT]: 900, [DINING]: 31.5 } },
    // 20 + 3000; 227.55 + 1003. Groceries 80.30 + 15.50 + 62.40, Dining 45 + 22, Transport 25 + 18.60
    { start: '2023-12-15', end: '2024-01-14', income: 3020, expenses: 1230.55, balance: 1789.45,
      byCategory: { [GROCERIES]: 158.2, [RENT]: 900, [UTILITIES]: 61.75, [DINING]: 67, [TRANSPORT]: 43.6 } },
    // 0 + 3100; 228 + 1043.80. Groceries 97.10 + 48.90, Dining 38.50 + 85, Transport 12.15 + 9.90
    { start: '2024-01-15', end: '2024-02-14', income: 3100, expenses: 1271.8, balance: 1828.2,
      byCategory: { [GROCERIES]: 146, [RENT]: 900, [UTILITIES]: 70.25, [DINING]: 123.5, [TRANSPORT]: 22.05 } },
    // 45.50 + 3100; 242.35 + 1350. Groceries 101.35 + 0.01 + 210.45 + 189.55
    { start: '2024-02-15', end: '2024-03-14', income: 3145.5, expenses: 1592.35, balance: 1553.15,
      byCategory: { [GROCERIES]: 501.36, [RENT]: 950, [UTILITIES]: 66, [DINING]: 74.99 } },
    // March, second part only
    { start: '2024-03-15', end: '2024-04-14', income: 250, expenses: 261.5, balance: -11.5,
      byCategory: { [GROCERIES]: 33.33, [UTILITIES]: 58.3, [DINING]: 79.67, [TRANSPORT]: 90.2 } },
  ],
};

/** Puts the baseline into the current test database with plain SQL. Call freshDb({ seed: false }) first. */
export const loadBaseline = (settings: { monthStartDay?: number; theme?: 'light' | 'dark' | null } = {}): void => {
  const { monthStartDay = 1, theme = 'dark' } = settings;
  baselineCategories.forEach((c) =>
    db.runSync('INSERT INTO categories (id, emoji, name, type) VALUES (?, ?, ?, ?)', [c.id, c.emoji, c.name, c.type])
  );
  baselineBudgets.forEach((b) =>
    db.runSync('INSERT INTO budgets (categoryId, amount) VALUES (?, ?)', [b.categoryId, b.amount])
  );
  baselineTransactions.forEach((t) =>
    db.runSync(
      `INSERT INTO transactions (id, amount, type, categoryId, note, date, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [t.id, t.amount, t.type, t.categoryId, t.note, t.date, t.createdAt, t.updatedAt]
    )
  );
  db.runSync(`INSERT INTO settings (key, value) VALUES ('monthStartDay', ?)`, [String(monthStartDay)]);
  if (theme) db.runSync(`INSERT INTO settings (key, value) VALUES ('theme', ?)`, [theme]);
};
