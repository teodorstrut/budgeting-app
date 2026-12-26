import { transactionRepository, Transaction } from '../database/repositories/transactionRepository';
import { categoryRepository } from '../database/repositories/categoryRepository';
import { syncDeletionRepository } from '../database/repositories/syncDeletionRepository';
import { settingsService } from './settingsService';
import { monthUtils } from '../utils/monthUtils';
import { SyncRow } from '../types/sync';
import db from '../database/connection';
import { isValidTransactionType } from '../utils/validators';

const toIsoDate = (raw: string | undefined): string => {
  if (!raw) return '';
  return raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`;
};

const getCategoryMap = () =>
  new Map(categoryRepository.getAll().map((category) => [category.id, category]));

const toSyncRow = (
  transaction: Transaction,
  categoriesById: ReturnType<typeof getCategoryMap>
): SyncRow => {
  const category = transaction.categoryId != null ? categoriesById.get(transaction.categoryId) : undefined;
  const categoryText = [category?.emoji ?? '', category?.name ?? 'Uncategorized']
    .join(' ')
    .trim();

  return {
    id: transaction.id!,
    name: transaction.note?.trim() || 'Untitled transaction',
    type: transaction.type,
    category: categoryText,
    amount: transaction.amount,
    datetime: transaction.date,
    updatedAt: toIsoDate(transaction.updatedAt),
  };
};

const validateTransaction = (transaction: { amount: number; type: string; date: string; categoryId?: number }) => {
  if (typeof transaction.amount !== 'number' || transaction.amount <= 0 || !Number.isFinite(transaction.amount)) {
    throw new Error('Amount must be a positive number.');
  }
  if (!isValidTransactionType(transaction.type)) {
    throw new Error("Type must be 'income' or 'expense'.");
  }
  if (!transaction.date || Number.isNaN(new Date(transaction.date).getTime())) {
    throw new Error('Date must be a valid ISO string.');
  }
  if (transaction.categoryId != null) {
    const category = categoryRepository.getById(transaction.categoryId);
    if (!category) {
      throw new Error(`Category with id ${transaction.categoryId} does not exist.`);
    }
  }
};

export const transactionService = {
  addTransaction: (transaction: Omit<Transaction, 'id' | 'createdAt' | 'updatedAt'>) => {
    validateTransaction(transaction);
    return transactionRepository.create(transaction);
  },

  /**
   * Adds several transactions as one unit (for example the slices of a split bill): every item is
   * validated first, then all are inserted in one database transaction, so either all are saved or none.
   * Returns the new ids in the order given.
   */
  addTransactions: (transactions: Omit<Transaction, 'id' | 'createdAt' | 'updatedAt'>[]): number[] => {
    transactions.forEach(validateTransaction);
    if (transactions.length === 0) return [];
    db.execSync('BEGIN TRANSACTION');
    try {
      const ids = transactions.map((transaction) => transactionRepository.create(transaction));
      db.execSync('COMMIT');
      return ids;
    } catch (error) {
      db.execSync('ROLLBACK');
      throw error;
    }
  },

  getTransactions: () => {
    return transactionRepository.getAll();
  },

  updateTransaction: (id: number, updates: Partial<Omit<Transaction, 'id' | 'createdAt' | 'updatedAt'>>) => {
    const existing = transactionRepository.getById(id);
    if (!existing) {
      throw new Error(`Transaction with id ${id} does not exist.`);
    }
    validateTransaction({ ...existing, ...updates });
    transactionRepository.update(id, updates);
  },

  deleteTransaction: (id: number) => {
    // An id that is not there (already deleted, or never existed) needs no tombstone.
    if (!transactionRepository.getById(id)) return;
    db.execSync('BEGIN TRANSACTION');
    try {
      syncDeletionRepository.recordTransactionDeletion(id, new Date().toISOString());
      transactionRepository.delete(id);
      db.execSync('COMMIT');
    } catch (error) {
      db.execSync('ROLLBACK');
      throw error;
    }
  },

  getSummaryForDateRange: (startDate: string, endDate: string) => {
    const transactions = transactionRepository.getByDateRange(startDate, endDate);
    let totalIncome = 0;
    let totalExpenses = 0;
    transactions.forEach(t => {
      if (t.type === 'income') {
        totalIncome += t.amount;
      } else /* istanbul ignore else -- the database CHECK allows only income and expense, so no third type exists */ if (t.type === 'expense') {
        totalExpenses += t.amount;
      }
    });
    return { totalIncome, totalExpenses, balance: totalIncome - totalExpenses };
  },

  /**
   * Get summary for the current month period based on monthStartDay setting
   */
  getCurrentMonthSummary: () => {
    const monthStartDay = settingsService.getMonthStartDay();
    const monthStart = monthUtils.getCurrentMonthStart(monthStartDay);
    const monthEnd = monthUtils.getCurrentMonthEnd(monthStartDay);
    return transactionService.getSummaryForDateRange(monthStart, monthEnd);
  },

  /**
   * Get transactions for the current month period based on monthStartDay setting
   */
  getTransactionsForCurrentMonth: (limit?: number) => {
    const monthStartDay = settingsService.getMonthStartDay();
    const monthStart = monthUtils.getCurrentMonthStart(monthStartDay);
    const monthEnd = monthUtils.getCurrentMonthEnd(monthStartDay);

    const transactions = transactionRepository.getByDateRange(monthStart, monthEnd);
    
    const sorted = transactions.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    return limit ? sorted.slice(0, limit) : sorted;
  },

  /**
   * Get all monthly summaries for a given date range, respecting monthStartDay
   */
  getMonthlySummaries: (startDate: string, endDate: string) => {
    const monthStartDay = settingsService.getMonthStartDay();
    const periods = monthUtils.getMonthPeriods(monthStartDay, startDate, endDate);
    
    return periods.map(([periodStart, periodEnd]) => ({
      startDate: periodStart,
      endDate: periodEnd,
      summary: transactionService.getSummaryForDateRange(periodStart, periodEnd),
    }));
  },

  getRecentTransactions: (limit: number = 10) => {
    const transactions = transactionRepository.getAll();
    return transactions.slice(0, limit);
  },

  getRecentTransactionsForDateRange: (startDate: string, endDate: string, limit: number = 10) => {
    const transactions = transactionRepository.getByDateRange(startDate, endDate);
    return transactions.slice(0, limit);
  },

  /**
   * Notes already used in a category (null = uncategorised), the source of the note suggestions.
   * Pass excludeId to leave out the transaction being edited.
   */
  getNoteHistory: (categoryId: number | null, type: 'income' | 'expense', excludeId?: number) => {
    return transactionRepository.getNoteHistory(categoryId, type, excludeId);
  },

  getRowsForGoogleSync: (): SyncRow[] => {
    const categoriesById = getCategoryMap();
    return transactionRepository.getAll()
      .filter((transaction) => !transaction.isReadOnly)
      .map((transaction) => toSyncRow(transaction, categoriesById));
  },

  getRowsChangedSince: (lastSync: string): SyncRow[] => {
    const categoriesById = getCategoryMap();
    return transactionRepository.getChangedSince(lastSync)
      .filter((transaction) => !transaction.isReadOnly)
      .map((transaction) => toSyncRow(transaction, categoriesById));
  },

  getDeletedRowsChangedSince: (lastSync: string): Array<{ id: number; deletedAt: string }> => {
    return syncDeletionRepository
      .getDeletedSince(lastSync)
      .map((row) => ({
        id: row.transactionId,
        // deletedAt is NOT NULL and compared after a non-empty time, so toIsoDate never returns ''
        // and the fallback cannot happen.
        deletedAt: toIsoDate(row.deletedAt) || /* istanbul ignore next */ row.deletedAt,
      }));
  },

  /**
   * Returns total expense amount per category for the given date range.
   */
  getCategorySpendingForMonth: (
    startDate: string,
    endDate: string,
    type: 'expense' | 'income' = 'expense'
  ): { categoryId: number; categoryName: string; emoji: string; totalSpent: number }[] => {
    return transactionRepository.getCategoryTotalsForDateRange(startDate, endDate, type);
  },

  /**
   * Returns per-period total expense amounts for use in a spending evolution chart.
   * Pass categoryId to filter by a single category, or null/undefined for all.
   */
  getSpendingEvolutionForPeriods: (
    periods: { start: string; end: string }[],
    categoryId?: number | null,
    type: 'expense' | 'income' = 'expense'
  ): { start: string; end: string; total: number }[] => {
    return periods.map(({ start, end }) => ({
      start,
      end,
      total: transactionRepository.getExpenseTotalForDateRange(start, end, categoryId, type),
    }));
  },

  /**
   * Returns all transactions for a specific category within a date range,
   * ordered newest first. Used for the Reports category drilldown modal.
   */
  getTransactionsForCategory: (categoryId: number, startDate: string, endDate: string): Transaction[] => {
    return transactionRepository
      .getByDateRange(startDate, endDate)
      .filter((t) => t.categoryId === categoryId);
  },
};