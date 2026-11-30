import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
} from 'react-native';
import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useTheme } from '../providers/ThemeProvider';
import { Header } from '../components/layout/Header';
import { NavBar } from '../components/layout/NavBar';
import { AddTransactionButton } from '../components/layout/AddTransactionButton';
import { MonthNavigator } from '../components/layout/MonthNavigator';
import { TransactionItem } from '../components/data/TransactionItem';
import { AppTextInput } from '../components/ui/AppTextInput';
import { OwnershipToggle } from '../components/ui/OwnershipToggle';
import { transactionService } from '../services/transactionService';
import { parseLocalDate } from '../utils/monthUtils';
import { categoryRepository } from '../database/repositories/categoryRepository';
import { Transaction } from '../database/repositories/transactionRepository';
import { parseMaybeDate } from '../utils/formatting';
import { useMonthAnchor } from '../hooks/useMonthAnchor';

// What a row shows for a transaction without a category / without a note (the latter is the fallback
// in TransactionItem); the search matches these labels too.
const UNCATEGORIZED_LABEL = 'Uncategorized';
const UNNAMED_LABEL = 'Unnamed';

interface GroupedTransactions {
  key: string;
  heading: string;
  items: Transaction[];
  total: number;
}

const formatMonthWindowLabel = (start: Date, end: Date) => {
  const sameMonth = start.getMonth() === end.getMonth() && start.getFullYear() === end.getFullYear();

  if (sameMonth) {
    return start.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  }

  return `${start.toLocaleDateString(undefined, { month: 'short' })} ${start.getDate()} - ${end.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })}`;
};

const formatSectionHeading = (date: Date) => {
  const today = new Date();
  const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const dateStart = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const oneDay = 24 * 60 * 60 * 1000;

  if (dateStart === todayStart) {
    return `Today, ${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
  }

  if (dateStart === todayStart - oneDay) {
    return `Yesterday, ${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
  }

  return date.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
};

export default function History() {
  const { theme } = useTheme();
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [ownershipFilter, setOwnershipFilter] = useState<'mine' | 'all'>('mine');
  const { periodStart, periodEnd, monthStartDay, moveMonth, focusTick } = useMonthAnchor();

  // Reloaded on every focus, so a category created or renamed while the screen was away shows up.
  const categoriesById = useMemo(
    () => new Map(categoryRepository.getAll().map((category) => [category.id, category])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [focusTick]
  );

  const monthWindow = useMemo(() => {
    const end = parseLocalDate(periodEnd);
    end.setHours(23, 59, 59, 999);
    return {
      startStr: periodStart,
      endStr: periodEnd,
      start: parseLocalDate(periodStart),
      end,
    };
  }, [periodStart, periodEnd]);

  const groupedTransactions = useMemo<GroupedTransactions[]>(() => {
    const normalizedQuery = query.trim().toLowerCase();
    const transactions = transactionService.getTransactions().filter((item) => {
      const txDate = parseMaybeDate(item.date);
      if (!txDate) {
        return false;
      }

      if (txDate < monthWindow.start || txDate > monthWindow.end) {
        return false;
      }

      if (ownershipFilter === 'mine' && item.isReadOnly === 1) {
        return false;
      }

      if (!normalizedQuery) {
        return true;
      }

      // Search what the row shows: its fallback labels included.
      const categoryName = (item.categoryId != null ? categoriesById.get(item.categoryId)?.name : undefined) || UNCATEGORIZED_LABEL;
      const note = item.note || UNNAMED_LABEL;
      const amount = item.amount.toString();

      return (
        note.toLowerCase().includes(normalizedQuery) ||
        categoryName.toLowerCase().includes(normalizedQuery) ||
        amount.includes(normalizedQuery)
      );
    });

    // Always display entries in reverse chronological order.
    transactions.sort((a, b) => {
      const dateA = parseMaybeDate(a.date)?.getTime() ?? 0;
      const dateB = parseMaybeDate(b.date)?.getTime() ?? 0;
      return dateB - dateA;
    });

    const grouped = new Map<string, { date: Date; items: Transaction[] }>();

    transactions.forEach((item) => {
      const date = parseMaybeDate(item.date);
      if (!date) {
        return;
      }

      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
        date.getDate()
      ).padStart(2, '0')}`;

      const existing = grouped.get(key);
      if (existing) {
        existing.items.push(item);
      } else {
        grouped.set(key, { date, items: [item] });
      }
    });

    return [...grouped.entries()]
      .sort((a, b) => b[1].date.getTime() - a[1].date.getTime())
      .map(([key, value]) => ({
        key,
        heading: formatSectionHeading(value.date),
        items: value.items,
        total: value.items.reduce(
          (sum, item) => sum + (item.type === 'income' ? item.amount : -item.amount),
          0
        ),
      }));
  // focusTick is intentionally included to force re-fetch from DB on screen focus
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categoriesById, monthWindow.start, monthWindow.end, query, ownershipFilter, focusTick]);

  const navigateToEdit = (transaction: Transaction) => {
    if (transaction.id == null) {
      return;
    }
    router.push({ pathname: '/add', params: { editId: transaction.id.toString() } });
  };


  return (
    <View style={[styles.container, { backgroundColor: theme.colors.surface }]}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <Header title="History" rightIconName="cog" onRightPress={() => router.push('/settings')} />

        <MonthNavigator
          label={formatMonthWindowLabel(monthWindow.start, monthWindow.end)}
          onPrevious={() => moveMonth(-1)}
          onNext={() => moveMonth(1)}
        />

        <Text style={[styles.periodHint, { color: theme.colors.outline }]}>Month starts on day {monthStartDay}</Text>

        <View style={styles.toolbarRow}>
          <OwnershipToggle value={ownershipFilter} onChange={setOwnershipFilter} />
        </View>

        <View style={[styles.searchBox, { backgroundColor: theme.colors.surfaceContainerLow }]}>
          <FontAwesome name="search" size={14} color={theme.colors.outline} />
          <AppTextInput
            style={styles.searchInput}
            value={query}
            onChangeText={setQuery}
            placeholder="Search note, category, or amount"
            testID="history-search"
          />
        </View>

        <View style={styles.sectionsWrap}>
          {groupedTransactions.length === 0 ? (
            <View style={[styles.emptyCard, { backgroundColor: theme.colors.surfaceContainerLow }]}>
              <Text style={[styles.emptyTitle, { color: theme.colors.onSurface }]}>No transactions in this period</Text>
              <Text style={[styles.emptySubtitle, { color: theme.colors.onSurfaceVariant }]}>Adjust month or search to see entries.</Text>
            </View>
          ) : (
            groupedTransactions.map((group) => (
              <View key={group.key} style={styles.daySection}>
                <View style={styles.dayHeadingRow}>
                  <Text style={[styles.dayHeading, { color: theme.colors.onSurfaceVariant }]}>{group.heading}</Text>

                  <View style={styles.dayHeadingRight}>
                    <Text
                      style={[
                        styles.dayTotal,
                        { color: group.total >= 0 ? theme.colors.primary : theme.colors.secondary },
                      ]}
                    >
                      {`${group.total >= 0 ? '+' : '-'}$${Math.abs(group.total).toFixed(2)}`}
                    </Text>

                    <TouchableOpacity
                      style={[styles.dayAddButton, { backgroundColor: theme.colors.primary }]}
                      onPress={() => router.push({ pathname: '/add', params: { date: group.items[0].date } })}
                      testID={`day-add-${group.key}`}
                      accessibilityLabel={`Add transaction on ${group.heading}`}
                      activeOpacity={0.8}
                    >
                      <Text style={[styles.dayAddButtonText, { color: theme.colors.onPrimary }]}>+</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                <View style={styles.dayItemsWrap}>
                  {group.items.map((transaction) => {
                    const category = transaction.categoryId != null ? categoriesById.get(transaction.categoryId) : undefined;

                    return (
                      <TransactionItem
                        key={transaction.id?.toString() || `${transaction.amount}-${transaction.date}`}
                        transaction={transaction}
                        categoryEmoji={category?.emoji}
                        categoryName={category?.name || UNCATEGORIZED_LABEL}
                        onPress={transaction.isReadOnly !== 1 ? navigateToEdit : undefined}
                        dateDisplayMode="time"
                        isForeign={transaction.isReadOnly === 1}
                      />
                    );
                  })}
                </View>
              </View>
            ))
          )}
        </View>
      </ScrollView>

      <AddTransactionButton />
      <NavBar />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 220,
  },
  periodHint: {
    fontSize: 12,
    marginBottom: 14,
  },
  toolbarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 14,
    paddingHorizontal: 12,
    height: 48,
    marginBottom: 10,
    borderWidth: 1,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    height: 48,
    marginTop: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
    paddingHorizontal: 0,
  },
  sectionsWrap: {
    marginTop: 14,
    gap: 16,
  },
  daySection: {
    gap: 10,
  },
  dayHeadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dayHeading: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1,
    textTransform: 'uppercase',
    marginLeft: 2,
  },
  dayHeadingRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dayTotal: {
    fontSize: 13,
    fontWeight: '800',
  },
  dayAddButton: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayAddButtonText: {
    fontSize: 14,
    fontWeight: 'bold',
    lineHeight: 16,
  },
  dayItemsWrap: {
    gap: 8,
  },
  transactionRow: {
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  transactionLeftWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: 10,
    marginRight: 10,
  },
  categoryBadge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 2,
    borderStyle: 'dotted',
    alignItems: 'center',
    justifyContent: 'center',
  },
  categoryEmoji: {
    fontSize: 20,
  },
  transactionTextWrap: {
    flex: 1,
  },
  transactionTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  transactionMeta: {
    marginTop: 2,
    fontSize: 12,
    fontWeight: '500',
  },
  amountAndMenuWrap: {
    alignItems: 'flex-end',
    gap: 4,
  },
  amount: {
    fontSize: 16,
    fontWeight: '800',
  },
  chevron: {
    marginTop: 2,
  },
  emptyCard: {
    borderRadius: 18,
    padding: 20,
    alignItems: 'center',
    marginTop: 18,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  emptySubtitle: {
    marginTop: 6,
    fontSize: 13,
    textAlign: 'center',
  },
});