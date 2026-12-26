import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInputInstance,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Alert,
  Platform,
  Keyboard,
  KeyboardAvoidingView,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router/react-navigation';
import { useTheme } from '../providers/ThemeProvider';
import { useSharedStyles } from '../theme/styles';
import { transactionService } from '../services/transactionService';
import { categoryRepository } from '../database/repositories/categoryRepository';
import { TransactionDateTimeField } from '../components/ui/TransactionDateTimeField';
import { CalculatorKeypad } from '../components/ui/CalculatorKeypad';
import { ToggleButtonGroup } from '../components/ui/ToggleButtonGroup';
import { FontAwesome } from '@expo/vector-icons';
import { Header } from '../components/layout/Header';
import { CategoryPickerModal } from '../components/ui/CategoryPickerModal';
import { AppInputLabel } from '../components/ui/AppInputLabel';
import { AppTextInput } from '../components/ui/AppTextInput';
import { AppSelectorField } from '../components/ui/AppSelectorField';
import { NoteSuggestions } from '../components/ui/NoteSuggestions';
import { transactionRepository } from '../database/repositories/transactionRepository';
import { confirmDialog } from '../utils/confirmDialog';
import { rankNoteSuggestions } from '../utils/noteSuggestions';
import { useCalculatorKeypad } from '../hooks/useCalculatorKeypad';

export default function AddTransaction() {
  const { theme } = useTheme();
  const shared = useSharedStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{ editId?: string; date?: string }>();
  const editId = params.editId ? Number.parseInt(params.editId, 10) : undefined;
  const isEditing = editId != null && !Number.isNaN(editId);

  const noteRef = useRef<TextInputInstance>(null);

  const calc = useCalculatorKeypad(!isEditing);
  const [amount, setAmount] = useState('');
  const [type, setType] = useState<'income' | 'expense'>('expense');
  const [note, setNote] = useState('');
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  // Measured, to place the suggestions dropdown right under the note field.
  const [cardTop, setCardTop] = useState(0);
  const [noteBottomInCard, setNoteBottomInCard] = useState(0);
  const [date, setDate] = useState(() => {
    if (params.date) {
      const parsed = new Date(params.date);
      if (!Number.isNaN(parsed.getTime())) {
        return parsed;
      }
    }
    return new Date();
  });
  const [categories, setCategories] = useState(categoryRepository.getAllSortedByUsage());
  // The category chosen for each type, kept for the lifetime of the screen so switching the type away
  // and back restores it. A type with no entry uses the default (first category of that type); an entry
  // of null means "no category" on purpose (an uncategorised transaction being edited).
  const [chosenByType, setChosenByType] = useState<Partial<Record<'income' | 'expense', number | null>>>({});
  const [categoryPickerVisible, setCategoryPickerVisible] = useState(false);

  useFocusEffect(
    useCallback(() => {
      const all = categoryRepository.getAllSortedByUsage();
      setCategories(all);
    }, [])
  );

  // Loads the edited transaction into form state and navigates away if it was
  // deleted elsewhere — genuine side effects (DB read + Alert/navigation), not
  // pure derived state, so it can't be moved into a memo or render-time adjustment.
  useEffect(() => {
    if (!isEditing || editId == null) {
      return;
    }

    const existing = transactionRepository.getById(editId);
    if (!existing) {
      Alert.alert('Not found', 'This transaction no longer exists.', [
        { text: 'OK', onPress: () => router.back() },
      ]);
      return;
    }

    // eslint-disable-next-line react-hooks/set-state-in-effect
    setAmount(existing.amount.toString());
    setType(existing.type);
    setNote(existing.note ?? '');
    setChosenByType({ [existing.type]: existing.categoryId ?? null });

    const parsedDate = new Date(existing.date);
    if (!Number.isNaN(parsedDate.getTime())) {
      setDate(parsedDate);
    }
  }, [editId, isEditing, router]);

  const filteredCategories = useMemo(
    () => categories.filter((cat) => cat.type === type),
    [categories, type]
  );

  // The category in use: the one remembered for this type if it still exists (null = none on purpose),
  // otherwise the first category of the type. Derived, so it follows `type` and a reloaded `categories`.
  const categoryId = useMemo(() => {
    const chosen = chosenByType[type];
    if (chosen === null) {
      return null;
    }
    if (chosen !== undefined && filteredCategories.some((cat) => cat.id === chosen)) {
      return chosen;
    }
    return filteredCategories[0]?.id ?? null;
  }, [chosenByType, type, filteredCategories]);

  const selectedCategory = useMemo(
    () => categories.find((cat) => cat.id === categoryId) ?? null,
    [categories, categoryId]
  );

  // Read once per category, not per keystroke. The edited transaction must not suggest its own note.
  const noteHistory = useMemo(
    () => transactionService.getNoteHistory(categoryId, type, isEditing ? editId : undefined),
    [categoryId, type, isEditing, editId]
  );
  const noteSuggestions = suggestionsOpen ? rankNoteSuggestions(noteHistory, note) : [];

  // The dropdown lies over the date field. On Android the keyboard can be hidden while the note keeps
  // the focus, so without this it would stay in the way.
  useEffect(() => {
    const subscription = Keyboard.addListener('keyboardDidHide', () => setSuggestionsOpen(false));
    return () => subscription.remove();
  }, []);

  const handleSave = () => {
    const parsedAmount = parseFloat(amount);
    if (Number.isNaN(parsedAmount) || parsedAmount <= 0) {
      Alert.alert('Invalid amount', 'Please enter a valid amount greater than 0.');
      return;
    }

    if (isEditing && editId != null) {
      transactionService.updateTransaction(editId, {
        amount: parsedAmount,
        type,
        categoryId: categoryId ?? undefined,
        note: note.trim(),
        date: new Date(date).toISOString(),
      });

      router.back();
      return;
    }

    // Saving without a category is intentional: a transaction may be uncategorised (shown as "Uncategorized").
    transactionService.addTransaction({
      amount: parsedAmount,
      type,
      categoryId: categoryId ?? undefined,
      note: note.trim(),
      date: new Date(date).toISOString(),
    });

    router.back();
  };

  const handleDelete = () => {
    if (editId == null) {
      return;
    }
    confirmDialog(
      'Delete transaction',
      'This cannot be undone. Are you sure?',
      () => {
        transactionService.deleteTransaction(editId);
        router.back();
      },
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.surface }]}>
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 24 : 0}
    >
      <ScrollView
        contentContainerStyle={[styles.scrollContent, { paddingBottom: calc.visible && calc.height > 0 ? calc.height : Math.max(insets.bottom + 16, 32) }]}
        keyboardShouldPersistTaps="handled"
      >
        <Header
          title={isEditing ? 'Edit Transaction' : 'Add Transaction'}
          titleColor={theme.colors.primary}
          showBackButton
          onBackPress={() => router.back()}
          containerStyle={styles.addHeaderSpacing}
        />

        <View
          testID="transaction-card"
          style={[styles.card, { backgroundColor: theme.colors.surfaceContainerHigh }]}
          onLayout={(e) => setCardTop(e.nativeEvent.layout.y)}
        >
          <AppInputLabel>Amount</AppInputLabel>
          <AppSelectorField testID="amount-field" onPress={() => { Keyboard.dismiss(); calc.open(); }}>
            <Text style={[styles.amountDisplayText, { color: amount ? theme.colors.onSurface ?? theme.colors.onSurfaceVariant : theme.colors.outline }]}>
              {amount ? `$${amount}` : '$0.00'}
            </Text>
            <FontAwesome name="calculator" size={16} color={theme.colors.primary} />
          </AppSelectorField>

          <ToggleButtonGroup
            options={[
              { label: 'Expense', value: 'expense' as const },
              { label: 'Income', value: 'income' as const },
            ]}
            selected={type}
            onSelect={setType}
            activeColor={type === 'expense' ? theme.colors.secondary : theme.colors.primary}
            activeTextColor={theme.colors.onPrimary}
            inactiveTextColor={theme.colors.onSurfaceVariant}
            borderColor={theme.colors.outline}
          />

          <AppInputLabel>Category</AppInputLabel>
          <AppSelectorField testID="category-field" onPress={() => { Keyboard.dismiss(); setCategoryPickerVisible(true); }}>
            {selectedCategory ? (
              <Text style={[styles.categorySelectorText, { color: theme.colors.onSurface ?? theme.colors.onSurfaceVariant }]}>
                {selectedCategory.emoji ? `${selectedCategory.emoji} ` : ''}{selectedCategory.name}
              </Text>
            ) : (
              <Text style={[styles.categorySelectorPlaceholder, { color: theme.colors.outline }]}>Select category…</Text>
            )}
            <FontAwesome name="chevron-up" size={12} color={theme.colors.onSurfaceVariant} />
          </AppSelectorField>

          <AppInputLabel>Note</AppInputLabel>
          <AppTextInput
            ref={noteRef}
            testID="note-input"
            placeholder="Optional details"
            value={note}
            onChangeText={(text) => {
              setNote(text);
              setSuggestionsOpen(true);
            }}
            onFocus={() => {
              calc.close();
              setSuggestionsOpen(true);
            }}
            onBlur={() => setSuggestionsOpen(false)}
            onLayout={(e) => setNoteBottomInCard(e.nativeEvent.layout.y + e.nativeEvent.layout.height)}
          />

          <TransactionDateTimeField value={date} onChange={setDate} />
        </View>

        <View
          style={[
            styles.footer,
            {
              backgroundColor: theme.colors.surfaceContainerHigh,
              borderColor: theme.colors.outlineVariant,
              marginBottom: insets.bottom,
            },
          ]}
        >
          <TouchableOpacity
            style={[shared.buttons.primaryLarge, styles.saveButton, { backgroundColor: theme.colors.primary }]}
            onPress={handleSave}
            testID="save-transaction"
          >
            <Text style={[shared.buttons.primaryLargeText, { color: theme.colors.onPrimary }]}>
              {isEditing ? 'Update Transaction' : 'Save Transaction'}
            </Text>
          </TouchableOpacity>
          {isEditing && (
            <TouchableOpacity
              style={[styles.deleteButton, { borderColor: theme.colors.secondary }]}
              onPress={handleDelete}
              testID="delete-transaction"
              accessibilityRole="button"
              accessibilityLabel="Delete transaction"
            >
              <FontAwesome name="trash" size={14} color={theme.colors.secondary} style={{ padding: 12 }} />
            </TouchableOpacity>
          )}
        </View>

        {/* Last, and outside the card, so it is drawn over the date field and the footer. */}
        <NoteSuggestions
          suggestions={noteSuggestions}
          onSelect={(suggestion) => {
            setNote(suggestion);
            setSuggestionsOpen(false);
            Keyboard.dismiss();
          }}
          style={[styles.noteSuggestions, { top: cardTop + noteBottomInCard }]}
        />
      </ScrollView>
    </KeyboardAvoidingView>
      <CategoryPickerModal
        visible={categoryPickerVisible}
        onClose={() => setCategoryPickerVisible(false)}
        categories={filteredCategories}
        selectedCategoryId={categoryId}
        selectedColor={type === 'expense' ? theme.colors.secondary : theme.colors.primary}
        onSelectCategory={(cat) => {
          setChosenByType((prev) => ({ ...prev, [type]: cat.id ?? null }));
          setCategoryPickerVisible(false);
          setTimeout(() => noteRef.current?.focus(), 300);
        }}
        emptyMessage="No categories yet."
        onManageCategories={() => {
          setCategoryPickerVisible(false);
          router.push({ pathname: '/manage-categories', params: { from: 'add', type } });
        }}
      />
      <CalculatorKeypad
        visible={calc.visible}
        initialValue={amount}
        onHeightChange={calc.onHeightChange}
        onConfirm={(val) => {
          setAmount(val);
          calc.close();
          if (!isEditing) {
            setCategoryPickerVisible(true);
          }
        }}
        onDismiss={calc.close}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scrollContent: {
    padding: 16,
  },
  addHeaderSpacing: {
    marginBottom: 18,
  },
  card: {
    borderRadius: 24,
    padding: 16,
  },
  // As wide as the fields: the padding of the scroll content plus that of the card.
  noteSuggestions: {
    left: 32,
    right: 32,
  },
  amountDisplayText: {
    fontSize: 22,
    fontWeight: '700',
  },
  footer: {
    marginTop: 16,
    padding: 16,
    borderWidth: 1,
    borderRadius: 24,
    display: 'flex',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  saveButton: {
    flexGrow: 1,
  },
  deleteButton: {
    borderRadius: 24,
    height: 54,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    borderWidth: 1,
  },
  categorySelectorText: {
    fontSize: 14,
    fontWeight: '600',
  },
  categorySelectorPlaceholder: {
    fontSize: 14,
    fontWeight: '400',
  },
});
