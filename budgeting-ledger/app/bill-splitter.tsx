import React, { useMemo, useRef, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInputInstance,
  TouchableOpacity,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FontAwesome } from '@expo/vector-icons';
import { useTheme } from '../providers/ThemeProvider';
import { useSharedStyles } from '../theme/styles';

import { EmptyState } from '../components/ui/EmptyState';
import { Category, categoryRepository } from '../database/repositories/categoryRepository';
import { transactionService } from '../services/transactionService';
import { CalculatorKeypad } from '../components/ui/CalculatorKeypad';
import { SplitSlider } from '../components/ui/SplitSlider';
import { AppInputLabel } from '../components/ui/AppInputLabel';
import { AppTextInput } from '../components/ui/AppTextInput';
import { Header } from '../components/layout/Header';
import { CategoryPickerModal } from '../components/ui/CategoryPickerModal';
import { TransactionDateTimeField } from '../components/ui/TransactionDateTimeField';
import { useCalculatorKeypad } from '../hooks/useCalculatorKeypad';
import { formatAmountForCalculator } from '../utils/formatting';

type Split = {
  category: Category;
  amount: number;
};

// Money is compared and added up in whole cents, so sums are exact (no 0.1 + 0.2 artefacts).
const toCents = (amount: number): number => Math.round(amount * 100);
const formatCents = (cents: number): string => (cents / 100).toFixed(2);
/** What the finalize step tolerates between the rows and the total, in cents. */
const TOLERANCE_CENTS = 1;

export default function BillSplitter() {
  const { theme } = useTheme();
  const shared = useSharedStyles();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [step, setStep] = useState<1 | 2>(1);
  const [totalAmount, setTotalAmount] = useState('');
  const [note, setNote] = useState('');
  const [date, setDate] = useState(() => new Date());
  const calc = useCalculatorKeypad<'total' | number>(true, 'total');
  const [splits, setSplits] = useState<Split[]>([]);
  const [categoryPickerVisible, setCategoryPickerVisible] = useState(false);

  const noteRef = useRef<TextInputInstance>(null);

  const expenseCategories = useMemo(
    () => (step === 2 ? categoryRepository.getAllSortedByUsage().filter((c) => c.type === 'expense') : []),
    [step]
  );

  const total = parseFloat(totalAmount) || 0;
  const totalCents = toCents(total);
  const allocatedCents = splits.reduce((sum, s) => sum + toCents(s.amount), 0);
  const remainingCents = Math.max(0, totalCents - allocatedCents);
  const overAllocatedCents = Math.max(0, allocatedCents - totalCents);
  const allocatedPct = totalCents > 0 ? Math.round((allocatedCents / totalCents) * 100) : 0;
  // Always worked out from the amount and the current total, never stored, so it cannot go stale.
  const percentageOf = (amount: number): number => (totalCents > 0 ? (toCents(amount) / totalCents) * 100 : 0);

  const colorForIndex = (index: number): string => {
    const colors = [
      theme.colors.primary,
      theme.colors.tertiaryContainer,
      theme.colors.secondary,
      theme.colors.primaryContainer,
    ];
    return colors[index % colors.length];
  };

  const availableCategories = useMemo(() => {
    const selectedIds = new Set(splits.map((s) => s.category.id));
    return expenseCategories.filter((category) => !selectedIds.has(category.id));
  }, [expenseCategories, splits]);

  const updateSplitByAmount = (index: number, rawAmount: number) => {
    const otherCents = splits.reduce((sum, s, i) => (i === index ? sum : sum + toCents(s.amount)), 0);
    const maxCents = Math.max(0, totalCents - otherCents);
    const clampedCents = Math.max(0, Math.min(toCents(rawAmount), maxCents));
    setSplits((prev) => prev.map((s, i) => (i === index ? { ...s, amount: clampedCents / 100 } : s)));
  };

  const getMaxPercentageForIndex = (index: number): number => {
    if (totalCents <= 0) {
      return 0;
    }

    const currentCents = toCents(splits[index]?.amount ?? 0);
    const otherCents = splits.reduce((sum, split, i) => {
      if (i === index) {
        return sum;
      }
      return sum + toCents(split.amount);
    }, 0);

    // Keep this stable while dragging and always allow at least the current value.
    const maxCentsForCurrent = Math.max(currentCents, totalCents - otherCents);
    return (maxCentsForCurrent / totalCents) * 100;
  };

  const updateSplitByPercentage = (index: number, pct: number) => {
    const maxPct = getMaxPercentageForIndex(index);
    const safePct = Math.max(0, Math.min(pct, maxPct));
    const cents = Math.round((safePct / 100) * totalCents);
    setSplits((prev) => prev.map((s, i) => (i === index ? { ...s, amount: cents / 100 } : s)));
  };

  const handleCalculatorConfirm = (value: string) => {
    if (calc.target === 'total') {
      setTotalAmount(value);
      calc.close();
      setTimeout(() => noteRef.current?.focus(), 300);
    } else {
      updateSplitByAmount(calc.target ?? 0, parseFloat(value) || 0);
      calc.close();
    }
  };

  const calcInitialValue = (): string => {
    if (calc.target === 'total' || calc.target == null) return totalAmount;
    const amount = splits[calc.target]?.amount ?? 0;
    return formatAmountForCalculator(amount);
  };

  const openCategoryPicker = () => setCategoryPickerVisible(true);

  const addCategorySplit = (category: Category) => {
    const newIndex = splits.length;
    setSplits((prev) => [...prev, { category, amount: 0 }]);
    setCategoryPickerVisible(false);
    setTimeout(() => {
      calc.open(newIndex);
    }, 300);
  };

  const removeCategorySplit = (index: number) => {
    // The later rows move up one place: a calculator still aimed at an index would edit the wrong row.
    calc.close();
    setSplits((prev) => prev.filter((_, i) => i !== index));
  };

  const handleFinalize = () => {
    const differenceCents = allocatedCents - totalCents;
    if (differenceCents < -TOLERANCE_CENTS) {
      Alert.alert(
        'Allocation incomplete',
        `You have $${formatCents(remainingCents)} left unallocated. Please allocate the full amount before finalizing.`,
      );
      return;
    }
    if (differenceCents > TOLERANCE_CENTS) {
      Alert.alert(
        'Allocation too high',
        `You have allocated $${formatCents(overAllocatedCents)} more than the bill total of $${formatCents(totalCents)}. Reduce a split before finalizing.`,
      );
      return;
    }

    // Rows at 0 are not saved. A difference within the tolerance is settled by the last saved row, so
    // that what is saved adds up to the total to the cent.
    const rows = splits
      .map((s) => ({ categoryId: s.category.id!, cents: toCents(s.amount) }))
      .filter((row) => row.cents > 0);
    rows[rows.length - 1].cents -= differenceCents;

    try {
      // All rows or none: a failure part way must not leave some of them saved.
      transactionService.addTransactions(
        rows
          .filter((row) => row.cents > 0)
          .map((row) => ({
            amount: row.cents / 100,
            type: 'expense' as const,
            categoryId: row.categoryId,
            note: note.trim() || undefined,
            date: date.toISOString(),
          })),
      );
    } catch (error) {
      Alert.alert('Could not save split', error instanceof Error ? error.message : 'An unexpected error occurred.');
      return;
    }
    router.back();
  };

  const onSurface = theme.colors.onSurface ?? theme.colors.onSurfaceVariant;

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.surface }]}>
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      {step === 1 ? (
        <ScrollView
          contentContainerStyle={[styles.scrollContent, { paddingBottom: calc.visible && calc.height > 0 ? calc.height : insets.bottom + 32 }]}
          keyboardShouldPersistTaps="handled"
        >
          <Header
            title="Split Bill"
            showBackButton
            onBackPress={() => router.back()}
            titleColor={theme.colors.primary}
          />

          <Text style={[styles.sectionLabel, { color: theme.colors.onSurfaceVariant }]}>Total Bill Amount</Text>

          <TouchableOpacity
            style={[styles.amountDisplayPill, { backgroundColor: theme.colors.surfaceContainerHigh }]}
            onPress={() => calc.open('total')}
            testID="total-amount-button"
            activeOpacity={0.8}
          >
            <Text style={[styles.currencySign, { color: theme.colors.primaryContainer }]}>$</Text>
            <Text testID="total-amount" style={[styles.amountText, { color: onSurface }]}>{totalAmount || '0'}</Text>
          </TouchableOpacity>

          <View style={[styles.card, { backgroundColor: theme.colors.surfaceContainerHigh }]}> 
            <AppInputLabel>Note (optional)</AppInputLabel>
            <AppTextInput
              ref={noteRef}
              value={note}
              onChangeText={setNote}
              placeholder="What's this bill for?"
              testID="split-note"
            />
            <TransactionDateTimeField value={date} onChange={setDate} />
          </View>

          <TouchableOpacity
            style={[
              shared.buttons.primaryLarge,
              styles.continueButton,
              { backgroundColor: total > 0 ? theme.colors.primary : theme.colors.surfaceContainerHigh },
            ]}
            onPress={() => {
              // An entry that was typed but not confirmed is discarded: step 2 must not open with the
              // keypad still aimed at the total.
              calc.close();
              setStep(2);
            }}
            disabled={total <= 0}
            testID="split-continue"
            activeOpacity={0.8}
          >
            <Text
              style={[
                shared.buttons.primaryLargeText,
                { color: total > 0 ? theme.colors.onPrimary : theme.colors.onSurfaceVariant },
              ]}
            >
              Continue →
            </Text>
          </TouchableOpacity>
        </ScrollView>
      ) : (
        <ScrollView
          contentContainerStyle={[styles.scrollContent, { paddingBottom: calc.visible && calc.height > 0 ? calc.height : insets.bottom + 32 }]}
          keyboardShouldPersistTaps="handled"
        >
          <Header
            title="Allocate Split"
            showBackButton
            onBackPress={() => {
              calc.close(); // it may still be aimed at a row, which step 1 does not show
              setStep(1);
            }}
            titleColor={theme.colors.primary}
          />

          <View style={[styles.card, { backgroundColor: theme.colors.surfaceContainerLow }]}> 
            <View style={styles.allocationHeader}>
              <View>
                <Text style={[styles.allocationTitle, { color: onSurface }]}>Allocation Status</Text>
                <Text testID="allocated-pct" style={[styles.allocationSubtitle, { color: theme.colors.onSurfaceVariant }]}>
                  {allocatedPct}% Assigned
                </Text>
              </View>
              <View style={styles.remainingGroup}>
                <Text testID="remaining-amount" style={[styles.remainingAmount, { color: theme.colors.secondary }]}>
                  ${formatCents(overAllocatedCents > 0 ? overAllocatedCents : remainingCents)}
                </Text>
                <Text style={[styles.remainingLabel, { color: theme.colors.onSurfaceVariant }]}>
                  {overAllocatedCents > 0 ? 'Over-allocated' : 'Remaining'}
                </Text>
              </View>
            </View>

            <View style={[styles.progressBar, { backgroundColor: theme.colors.surfaceContainerHighest }]}> 
              {splits
                .map((s, idx) => ({ s, idx }))
                .filter(({ s }) => s.amount > 0)
                .map(({ s, idx }) => (
                  <View
                    key={s.category.id}
                    testID={`progress-segment-${idx}`}
                    style={[styles.progressSegment, { flex: s.amount, backgroundColor: colorForIndex(idx) }]}
                  />
                ))}
              {remainingCents > 0 && (
                <View
                  testID="progress-remaining"
                  style={[
                    styles.progressSegment,
                    { flex: remainingCents / 100, backgroundColor: theme.colors.surfaceContainerHighest },
                  ]}
                />
              )}
            </View>
          </View>

          {splits.length === 0 ? (
            <EmptyState
              title="No categories added yet"
              subtitle="Tap Assign Leftovers to choose an expense category."
            />
          ) : (
            splits.map((split, index) => (
              <View
                key={split.category.id ?? `${split.category.name}-${index}`}
                style={[styles.categoryCard, { backgroundColor: theme.colors.surfaceContainer }]}
              >
                <View style={styles.categoryCardRow}>
                  <View style={styles.categoryLeft}>
                    <View style={[styles.emojiCircle, { backgroundColor: colorForIndex(index) + '28' }]}>
                      <Text style={styles.emojiText}>{split.category.emoji ?? '💰'}</Text>
                    </View>
                    <View>
                      <Text style={[styles.categoryName, { color: onSurface }]}>{split.category.name}</Text>
                      <Text testID={`split-pct-${index}`} style={[styles.categoryPct, { color: theme.colors.onSurfaceVariant }]}>
                        {percentageOf(split.amount).toFixed(0)}% of total
                      </Text>
                    </View>
                  </View>

                  <View style={styles.cardRightActions}>
                    <TouchableOpacity
                      style={[styles.amountPill, { backgroundColor: theme.colors.surfaceContainerHigh }]}
                      onPress={() => calc.open(index)}
                      testID={`split-amount-${index}`}
                      activeOpacity={0.8}
                    >
                      <Text style={[styles.amountPillText, { color: theme.colors.primary }]}>
                        ${split.amount.toFixed(2)}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.removePill, { backgroundColor: theme.colors.surfaceContainerHigh }]}
                      onPress={() => removeCategorySplit(index)}
                      testID={`remove-split-${index}`}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${split.category.name}`}
                      activeOpacity={0.8}
                    >
                      <FontAwesome name="times" size={12} color={theme.colors.onSurfaceVariant} />
                    </TouchableOpacity>
                  </View>
                </View>

                <SplitSlider
                  percentage={parseFloat(percentageOf(split.amount).toFixed(2))}
                  maximumValue={getMaxPercentageForIndex(index)}
                  trackColor={colorForIndex(index)}
                  surfaceColor={theme.colors.surfaceContainerHighest}
                  onValueChange={(v: number) => updateSplitByPercentage(index, v)}
                />
              </View>
            ))
          )}

          <TouchableOpacity
            style={[
              styles.leftoverButton,
              {
                borderColor: theme.colors.outlineVariant,
                opacity: availableCategories.length === 0 ? 0.4 : 1,
              },
            ]}
            onPress={openCategoryPicker}
            testID="split-add-category"
            disabled={availableCategories.length === 0}
            activeOpacity={0.75}
          >
            <View style={[styles.leftoverIconCircle, { backgroundColor: theme.colors.surfaceContainerHigh }]}> 
              <FontAwesome name="plus" size={14} color={theme.colors.onSurfaceVariant} />
            </View>
            <View>
              <Text style={[styles.leftoverTitle, { color: onSurface }]}>Assign Leftovers</Text>
              <Text style={[styles.leftoverSubtitle, { color: theme.colors.onSurfaceVariant }]}> 
                {availableCategories.length > 0
                  ? 'Pick an expense category to allocate'
                  : 'All expense categories are already added'}
              </Text>
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              shared.buttons.primaryLarge,
              styles.finalizeButton,
              { backgroundColor: allocatedCents > 0 ? theme.colors.primary : theme.colors.surfaceContainerHigh },
            ]}
            onPress={handleFinalize}
            testID="split-finalize"
            disabled={allocatedCents <= 0}
            activeOpacity={0.85}
          >
            <Text
              style={[
                shared.buttons.primaryLargeText,
                { color: allocatedCents > 0 ? theme.colors.onPrimary : theme.colors.onSurfaceVariant },
              ]}
            >
              Finalize Split
            </Text>
            <FontAwesome
              name="check-circle"
              size={20}
              color={allocatedCents > 0 ? theme.colors.onPrimary : theme.colors.onSurfaceVariant}
              style={{ marginLeft: 8 }}
            />
          </TouchableOpacity>
        </ScrollView>
      )}

    </KeyboardAvoidingView>

      <CategoryPickerModal
        visible={categoryPickerVisible}
        onClose={() => setCategoryPickerVisible(false)}
        categories={availableCategories}
        onSelectCategory={addCategorySplit}
        title="Pick Expense Category"
      />
      <CalculatorKeypad
        visible={calc.visible}
        initialValue={calcInitialValue()}
        onHeightChange={calc.onHeightChange}
        onConfirm={handleCalculatorConfirm}
        onDismiss={calc.close}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scrollContent: { padding: 16 },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    marginTop: 24,
    marginBottom: 12,
  },
  amountDisplayPill: {
    borderRadius: 20,
    paddingVertical: 24,
    paddingHorizontal: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  currencySign: {
    fontSize: 32,
    fontWeight: '800',
    marginRight: 4,
  },
  amountText: {
    fontSize: 52,
    fontWeight: '800',
    letterSpacing: -1,
  },
  card: {
    borderRadius: 20,
    padding: 16,
    marginBottom: 16,
  },
  continueButton: {
    marginTop: 8,
  },
  allocationHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    marginBottom: 16,
  },
  allocationTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  allocationSubtitle: {
    fontSize: 13,
    marginTop: 2,
  },
  remainingGroup: {
    alignItems: 'flex-end',
  },
  remainingAmount: {
    fontSize: 18,
    fontWeight: '700',
  },
  remainingLabel: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginTop: 2,
  },
  progressBar: {
    height: 12,
    borderRadius: 6,
    overflow: 'hidden',
    flexDirection: 'row',
  },
  progressSegment: {
    height: '100%',
  },
  categoryCard: {
    borderRadius: 20,
    padding: 16,
    marginBottom: 12,
    gap: 8,
  },
  categoryCardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  categoryLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  cardRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  emojiCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emojiText: {
    fontSize: 18,
  },
  categoryName: {
    fontSize: 15,
    fontWeight: '700',
  },
  categoryPct: {
    fontSize: 12,
    marginTop: 2,
  },
  amountPill: {
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 8,
    minWidth: 90,
    alignItems: 'center',
  },
  amountPillText: {
    fontSize: 14,
    fontWeight: '700',
  },
  removePill: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  slider: {
    width: '100%',
    height: 28,
    marginTop: 2,
  },
  leftoverButton: {
    borderRadius: 20,
    borderWidth: 2,
    borderStyle: 'dashed',
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 12,
  },
  leftoverIconCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  leftoverTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  leftoverSubtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  finalizeButton: {
    marginTop: 8,
    marginBottom: 16,
  },
});
