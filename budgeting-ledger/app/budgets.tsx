import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  Alert,
  ScrollView,
  ScrollViewInstance,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useFocusEffect } from 'expo-router/react-navigation';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FontAwesome } from '@expo/vector-icons';
import { useTheme } from '../providers/ThemeProvider';
import { Category, categoryRepository } from '../database/repositories/categoryRepository';
import { budgetService, BudgetEntry } from '../services/budgetService';
import { CalculatorKeypad } from '../components/ui/CalculatorKeypad';
import { CategoryPickerModal } from '../components/ui/CategoryPickerModal';
import { Card } from '../components/ui/Card';
import { EmptyState } from '../components/ui/EmptyState';
import { HouseholdBanner } from '../components/household/HouseholdBanner';
import { Header } from '../components/layout/Header';
import { NavBar } from '../components/layout/NavBar';
import { getCategoryAccentColor, getCategoryAccentBg } from '../utils/categoryColors';
import { useSharedStyles } from '../theme/styles';
import { useCalculatorKeypad } from '../hooks/useCalculatorKeypad';
import { formatAmountForCalculator } from '../utils/formatting';

type BudgetRow = BudgetEntry;

export default function Budgets() {
  const { theme } = useTheme();
  const shared = useSharedStyles();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [rows, setRows] = useState<BudgetRow[]>([]);
  const [allExpenseCategories, setAllExpenseCategories] = useState<Category[]>([]);
  const [categoryPickerVisible, setCategoryPickerVisible] = useState(false);
  const calc = useCalculatorKeypad<number>();

  const scrollViewRef = useRef<ScrollViewInstance>(null);

  // True while the rows on screen differ from what is saved. A focus must not throw those edits away.
  const hasUnsavedChangesRef = useRef(false);
  // The category just added from the picker, until its amount is confirmed: if the calculator is
  // dismissed first, the row is taken out again. wasDirty restores the flag above.
  const pendingNewRowRef = useRef<{ categoryId: number; wasDirty: boolean } | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!hasUnsavedChangesRef.current) {
        const existing = budgetService.getBudgetsWithCategories();
        setRows(existing.map((e) => ({ ...e })));
      }
      const allCats = categoryRepository.getAllSortedByUsage().filter((c) => c.type === 'expense');
      setAllExpenseCategories(allCats);
    }, [])
  );

  const totalMonthlyBudget = useMemo(
    () => rows.reduce((sum, r) => sum + r.amount, 0),
    [rows]
  );

  const availableCategories = useMemo(() => {
    const usedIds = new Set(rows.map((r) => r.categoryId));
    return allExpenseCategories.filter((c) => !usedIds.has(c.id!));
  }, [allExpenseCategories, rows]);

  const colorForIndex = getCategoryAccentColor;
  const bgForIndex = getCategoryAccentBg;

  const handleAddCategory = (cat: Category) => {
    const newIndex = rows.length;
    pendingNewRowRef.current = { categoryId: cat.id!, wasDirty: hasUnsavedChangesRef.current };
    hasUnsavedChangesRef.current = true;
    setRows((prev) => [
      ...prev,
      { categoryId: cat.id!, categoryName: cat.name, emoji: cat.emoji ?? '💰', amount: 0 },
    ]);
    setCategoryPickerVisible(false);
    setTimeout(() => {
      scrollViewRef.current?.scrollToEnd({ animated: true });
      openCalculatorFor(newIndex);
    }, 300);
  };

  const handleRemoveRow = (index: number) => {
    hasUnsavedChangesRef.current = true;
    setRows((prev) => prev.filter((_, i) => i !== index));
  };

  const openCalculatorFor = (index: number) => {
    calc.open(index);
  };

  const handleCalculatorConfirm = (value: string) => {
    const amount = parseFloat(value) || 0;
    const target = calc.target ?? 0;
    hasUnsavedChangesRef.current = true;
    if (pendingNewRowRef.current?.categoryId === rows[target]?.categoryId) {
      pendingNewRowRef.current = null; // an amount was confirmed: the new row stays
    }
    setRows((prev) =>
      prev.map((r, i) => (i === target ? { ...r, amount } : r))
    );
    calc.close();
  };

  const handleCalculatorDismiss = () => {
    const pending = pendingNewRowRef.current;
    if (pending && pending.categoryId === rows[calc.target ?? 0]?.categoryId) {
      // A category was added but no amount confirmed: do not leave a $0 row behind.
      pendingNewRowRef.current = null;
      hasUnsavedChangesRef.current = pending.wasDirty;
      setRows((prev) => prev.filter((r) => r.categoryId !== pending.categoryId));
    }
    calc.close();
  };

  const calcInitialValue = (): string => {
    const amount = rows[calc.target ?? 0]?.amount ?? 0;
    return amount > 0 ? formatAmountForCalculator(amount) : '';
  };

  const handleSave = () => {
    try {
      budgetService.saveBudgets(rows.map((r) => ({ categoryId: r.categoryId, amount: r.amount })));
    } catch (error) {
      // saveBudgets is all-or-nothing, so the previous budgets are still in place.
      Alert.alert('Could not save budgets', error instanceof Error ? error.message : String(error));
      return;
    }
    hasUnsavedChangesRef.current = false;
    Alert.alert('Saved', 'Your budgets have been saved.', [
      { text: 'OK', onPress: () => { if (router.canGoBack()) { router.back(); } else { router.replace('/'); } } },
    ]);
  };

  const onSurface = theme.colors.onSurface ?? theme.colors.onSurfaceVariant;

  const whole = `$${Math.floor(totalMonthlyBudget).toLocaleString()}`;
  const dec = `.${totalMonthlyBudget.toFixed(2).split('.')[1]}`;

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.surface }]}>
      <ScrollView
        ref={scrollViewRef}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: calc.visible && calc.height > 0 ? calc.height + 16 : insets.bottom + 160 }]}
        keyboardShouldPersistTaps="handled"
      >
        <Header
          title="Set Budget"
          titleColor={theme.colors.primary}
          rightIconName="cog"
          onRightPress={() => router.push('/settings')}
        />
        <HouseholdBanner />

        {/* Hero: Monthly Cap */}
        <View style={styles.heroSection}>
          <Text style={[styles.heroLabel, { color: theme.colors.onSurfaceVariant }]}>MONTHLY CAP</Text>
          <View style={styles.heroAmountRow}>
            <Text style={[styles.heroWhole, { color: onSurface }]}>{whole}</Text>
            <Text style={[styles.heroDec, { color: theme.colors.primary }]}>{dec}</Text>
          </View>
          <Text style={[styles.heroSubtext, { color: theme.colors.outline }]}>
            Total distribution across all active categories
          </Text>
        </View>

        {/* Section Header */}
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: onSurface }]}>Active Categories</Text>
          <TouchableOpacity
            style={[styles.addNewPill, { backgroundColor: theme.colors.primaryContainer + '22' }]}
            onPress={() => setCategoryPickerVisible(true)}
            testID="add-budget"
            activeOpacity={0.8}
          >
            <Text style={[styles.addNewText, { color: theme.colors.primary }]}>Add New</Text>
          </TouchableOpacity>
        </View>

        {/* Empty state */}
        {rows.length === 0 && (
          <EmptyState
            title="No budgets set yet"
            subtitle='Tap "Add New" to set a spending limit for an expense category.'
          />
        )}

        {/* Category Budget Rows */}
        {rows.map((row, index) => (
          <Card
            key={row.categoryId}
            style={styles.categoryCardExtra}
          >
            <View style={styles.categoryCardRow}>
              <View style={styles.categoryLeft}>
                <View style={[styles.emojiCircle, { backgroundColor: bgForIndex(index) }]}>
                  <Text style={styles.emojiText}>{row.emoji}</Text>
                </View>
                <Text style={[styles.categoryName, { color: onSurface }]}>{row.categoryName}</Text>
              </View>
              <View style={styles.categoryRight}>
                <TouchableOpacity
                  style={[styles.amountPill, { backgroundColor: theme.colors.surfaceContainerHighest }]}
                  onPress={() => openCalculatorFor(index)}
                  accessibilityRole="button"
                  accessibilityLabel={`Edit budget for ${row.categoryName}`}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.amountCurrency, { color: colorForIndex(index) }]}>$</Text>
                  <Text style={[styles.amountValue, { color: onSurface }]}>
                    {row.amount > 0
                      ? row.amount.toLocaleString(undefined, { maximumFractionDigits: 2 })
                      : '0'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.deleteButton, { backgroundColor: theme.colors.surfaceContainerHighest }]}
                  onPress={() => handleRemoveRow(index)}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove budget for ${row.categoryName}`}
                  activeOpacity={0.8}
                >
                  <FontAwesome name="times" size={13} color={theme.colors.onSurfaceVariant} />
                </TouchableOpacity>
              </View>
            </View>
          </Card>
        ))}
      </ScrollView>

      {/* Fixed Save Button */}
      <View
        style={[
          styles.saveButtonContainer,
          { backgroundColor: theme.colors.surface, paddingBottom: insets.bottom + 72 },
        ]}
      >
        <TouchableOpacity
          style={[shared.buttons.primaryLarge, styles.saveButton, { backgroundColor: theme.colors.primaryContainer }]}
          onPress={handleSave}
          testID="save-budgets"
          activeOpacity={0.85}
        >
          <FontAwesome name="save" size={18} color={theme.colors.onPrimary} style={styles.saveIcon} />
          <Text style={[shared.buttons.primaryLargeText, styles.saveText, { color: theme.colors.onPrimary }]}>Save Budgets</Text>
        </TouchableOpacity>
      </View>

      <NavBar />

      <CategoryPickerModal
        visible={categoryPickerVisible}
        onClose={() => setCategoryPickerVisible(false)}
        categories={availableCategories}
        onSelectCategory={handleAddCategory}
        emptyMessage="All expense categories already have budgets assigned."
      />

      <CalculatorKeypad
        visible={calc.visible}
        initialValue={calcInitialValue()}
        onHeightChange={calc.onHeightChange}
        onConfirm={handleCalculatorConfirm}
        onDismiss={handleCalculatorDismiss}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scrollContent: { padding: 16 },

  heroSection: { alignItems: 'center', paddingVertical: 32 },
  heroLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 2, textTransform: 'uppercase', marginBottom: 8 },
  heroAmountRow: { flexDirection: 'row', alignItems: 'flex-end' },
  heroWhole: { fontSize: 52, fontWeight: '800', letterSpacing: -1 },
  heroDec: { fontSize: 22, fontWeight: '700', marginBottom: 6 },
  heroSubtext: { fontSize: 13, textAlign: 'center', marginTop: 8, maxWidth: 200 },

  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, paddingHorizontal: 4 },
  sectionTitle: { fontSize: 20, fontWeight: '700' },
  addNewPill: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 9999 },
  addNewText: { fontSize: 13, fontWeight: '700' },

  categoryCardExtra: { marginBottom: 12 },
  categoryCardRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  categoryLeft: { flexDirection: 'row', alignItems: 'center', flex: 1, gap: 12 },
  emojiCircle: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  emojiText: { fontSize: 22 },
  categoryName: { fontSize: 17, fontWeight: '700', flexShrink: 1 },
  categoryRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  amountPill: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 9999, gap: 4 },
  amountCurrency: { fontSize: 12, fontWeight: '700' },
  amountValue: { fontSize: 17, fontWeight: '700', minWidth: 40, textAlign: 'right' },
  deleteButton: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },

  saveButtonContainer: { position: 'absolute', bottom: 0, left: 0, right: 0, paddingHorizontal: 16, paddingTop: 12 },
  saveButton: { paddingVertical: 18 },
  saveIcon: { marginRight: 10 },
  saveText: { fontSize: 17 },
});