import React, { useState } from 'react';
import { View, Text, TouchableOpacity, Alert, Platform, StyleSheet, ScrollView } from 'react-native';
import { useRouter } from 'expo-router';
import { useTheme } from '../providers/ThemeProvider';
import { useSharedStyles } from '../theme/styles';
import { Header } from '../components/layout/Header';
import { Card } from '../components/ui/Card';
import { useHousehold } from '../hooks/useHousehold';
import { resetService } from '../services/resetService';
import { settingsService } from '../services/settingsService';
import { MonthStartDayPicker, CustomDayPickerModal } from '../components/ui/MonthStartDayPicker';
import { ToggleButtonGroup } from '../components/ui/ToggleButtonGroup';
import { confirmDialog } from '../utils/confirmDialog';

export default function Settings() {
  const { theme, colorScheme, setColorScheme } = useTheme();
  const shared = useSharedStyles();
  const router = useRouter();
  const [resetDone, setResetDone] = useState(false);
  const [mockDataMessage, setMockDataMessage] = useState<string | null>(null);
  const [monthStartDay, setMonthStartDay] = useState(() => settingsService.getMonthStartDay());
  const [showCustomDayPicker, setShowCustomDayPicker] = useState(false);

  const { household } = useHousehold();
  const inHousehold = household?.status !== 'connected' ? [] : [
    'This clears this phone only. You stay in the household and sign in again afterwards.',
    ...(household.myRole === 'owner' ? ['You need your six words.'] : []),
  ];

  const handleReset = () => {
    confirmDialog(
      'Reset all data',
      ['This action is not reversible. By using this button you will erase all of your financial data.', ...inHousehold].join('\n\n'),
      async () => {
        try {
          await resetService.resetAllData();
          setResetDone(true);
        } catch (error) {
          Alert.alert('Reset failed', error instanceof Error ? error.message : 'An unexpected error occurred.');
        }
      },
      'Reset',
    );
  };

  const handleSeedMockData = () => {
    confirmDialog(
      'Load mock data',
      'This replaces all current categories, transactions, and budgets with generated sample data for local testing.',
      () => {
        try {
          // Development only. Required here, inside an `__DEV__` check, instead of imported at the
          // top of the file, so Metro leaves the demo-data module out of release bundles
          // (verified by `npm run check:bundle`).
          if (__DEV__) {
            // eslint-disable-next-line @typescript-eslint/no-require-imports
            const { seedMockData } = require('../database/mockData') as typeof import('../database/mockData');
            const summary = seedMockData();
            setMockDataMessage(`Loaded ${summary.categories} categories, ${summary.transactions} transactions, ${summary.budgets} budgets.`);
          }
        } catch (error) {
          Alert.alert('Mock data failed', error instanceof Error ? error.message : 'An unexpected error occurred.');
        }
      },
      'Load Mock Data',
    );
  };

  const handleMonthStartDayChange = (day: number) => {
    setMonthStartDay(day);
    settingsService.setMonthStartDay(day);
    setShowCustomDayPicker(false);
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.surface }]}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <Header
          title="Settings"
          showBackButton
          onBackPress={() => router.back()}
        />

        <View style={styles.content}>
          <Text style={[styles.pageTitle, { color: theme.colors.onSurface }]}>Settings</Text>
          <Text style={[styles.pageSubtitle, { color: theme.colors.onSurfaceVariant }]}>Configure your workspace and financial flow.</Text>

          <Card style={styles.sectionCard}>
            <Text style={[styles.sectionTitle, { color: theme.colors.onSurface }]}>Preferences</Text>

            <View style={styles.preferenceRow}>
              <Text style={[styles.preferenceTitle, { color: theme.colors.onSurface }]}>Appearance</Text>
            </View>
            <View style={styles.preferenceRow}>
              <Text style={[styles.preferenceSubtitle, { color: theme.colors.onSurfaceVariant }]}>Switch between visual modes</Text>
            </View>
            <View style={styles.preferenceRow}>
              <ToggleButtonGroup
                options={[
                  { label: 'Dark', value: 'dark' as const },
                  { label: 'Light', value: 'light' as const },
                ]}
                testIDPrefix="theme-toggle"
                selected={colorScheme}
                onSelect={setColorScheme}
                activeColor={theme.colors.primary}
                activeTextColor={theme.colors.onPrimary}
                inactiveTextColor={theme.colors.onSurfaceVariant}
                borderColor={theme.colors.outline}
              />
            </View>

            <MonthStartDayPicker
              value={monthStartDay}
              onChange={handleMonthStartDayChange}
              theme={theme}
              onOpenCustomPicker={() => setShowCustomDayPicker(true)}
            />

            <TouchableOpacity
              style={[styles.linkButton, { borderColor: theme.colors.outlineVariant, backgroundColor: theme.colors.surfaceContainerHigh }]}
              onPress={() => router.push('/manage-categories')}
              activeOpacity={0.8}
              testID="settings-manage-categories"
            >
              <View>
                <Text style={[styles.linkTitle, { color: theme.colors.onSurface }]}>Manage Categories</Text>
                <Text style={[styles.linkSubtitle, { color: theme.colors.onSurfaceVariant }]}>Create, edit, and remove categories</Text>
              </View>
              <Text style={[styles.linkChevron, { color: theme.colors.primary }]}>›</Text>
            </TouchableOpacity>
          </Card>

          {Platform.OS !== 'web' && (
            <Card style={styles.sectionCard}>
              <Text style={[styles.sectionTitle, { color: theme.colors.onSurface }]}>Your Data</Text>

              <TouchableOpacity
                style={[styles.linkButton, { borderColor: theme.colors.outlineVariant, backgroundColor: theme.colors.surfaceContainerHigh }]}
                onPress={() => router.push('/backup')}
                activeOpacity={0.8}
                testID="settings-backup"
              >
                <View>
                  <Text style={[styles.linkTitle, { color: theme.colors.onSurface }]}>Backup and Restore</Text>
                  <Text style={[styles.linkSubtitle, { color: theme.colors.onSurfaceVariant }]}>Save everything to a file, or bring it back</Text>
                </View>
                <Text style={[styles.linkChevron, { color: theme.colors.primary }]}>›</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.linkButton, { borderColor: theme.colors.outlineVariant, backgroundColor: theme.colors.surfaceContainerHigh }]}
                onPress={() => router.push('/household')}
                activeOpacity={0.8}
                testID="settings-household"
              >
                <View>
                  <Text style={[styles.linkTitle, { color: theme.colors.onSurface }]}>Household cloud</Text>
                  <Text style={[styles.linkSubtitle, { color: theme.colors.onSurfaceVariant }]}>Share a budget with your household</Text>
                </View>
                <Text style={[styles.linkChevron, { color: theme.colors.primary }]}>›</Text>
              </TouchableOpacity>
            </Card>
          )}

          {__DEV__ && (
            <Card style={styles.sectionCard}>
              <Text style={[styles.sectionTitle, { color: theme.colors.onSurface }]}>Developer Tools</Text>
              <Text style={[styles.hint, { color: theme.colors.outline }]}>Dev-build only — not shown in production.</Text>

              <TouchableOpacity
                style={[shared.buttons.primaryLarge, styles.resetButton, { backgroundColor: theme.colors.primary, borderColor: theme.colors.primary }]}
                onPress={handleSeedMockData}
                activeOpacity={0.8}
              >
                <Text style={[shared.buttons.primaryLargeText, styles.resetButtonText, { color: theme.colors.onPrimary ?? '#fff' }]}>
                  Load mock data
                </Text>
              </TouchableOpacity>

              {mockDataMessage && (
                <Text style={[styles.successText, { color: theme.colors.primary }]}>
                  {mockDataMessage}
                </Text>
              )}
            </Card>
          )}

          <Card style={styles.sectionCard}>
            <Text style={[styles.sectionTitle, { color: theme.colors.onSurface }]}>Danger Zone</Text>

            <TouchableOpacity
              style={[shared.buttons.primaryLarge, styles.resetButton, { backgroundColor: theme.colors.secondary, borderColor: theme.colors.secondary }]}
              onPress={handleReset}
              activeOpacity={0.8}
              testID="settings-reset"
            >
              <Text style={[shared.buttons.primaryLargeText, styles.resetButtonText, { color: theme.colors.onSecondary ?? '#fff' }]}>
                Reset all data
              </Text>
            </TouchableOpacity>

            {resetDone && (
              <Text style={[styles.successText, { color: theme.colors.primary }]}>
                Database reset successfully.
              </Text>
            )}

            <Text style={[styles.hint, { color: theme.colors.outline }]}>
              This action is not reversible. By using this button you will erase all of your financial data.
            </Text>
            {Platform.OS !== 'web' && (
              <Text style={[styles.hint, { color: theme.colors.outline }]}>
                Export a backup first if you may want your data back.
              </Text>
            )}
          </Card>
        </View>
      </ScrollView>

      <CustomDayPickerModal
        visible={showCustomDayPicker}
        currentDay={monthStartDay}
        onSelect={handleMonthStartDayChange}
        onClose={() => setShowCustomDayPicker(false)}
        theme={theme}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 32,
  },
  content: {
    paddingTop: 12,
    gap: 16,
  },
  pageTitle: {
    fontSize: 32,
    fontWeight: '800',
    letterSpacing: -1,
  },
  pageSubtitle: {
    fontSize: 15,
    lineHeight: 22,
  },
  sectionCard: { padding: 20, gap: 12 },
  sectionTitle: {
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 4,
  },
  preferenceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  preferenceCopy: {
    flex: 1,
  },
  preferenceTitle: {
    fontSize: 16,
    fontWeight: '600',
  },
  preferenceSubtitle: {
    fontSize: 13,
    lineHeight: 18,
    marginTop: 2,
  },

  resetButton: {
    borderWidth: 1,
    paddingVertical: 14,
  },
  resetButtonText: {
    fontSize: 15,
    fontWeight: '600',
  },
  successText: {
    fontSize: 14,
    fontWeight: '500',
    textAlign: 'center',
  },
  hint: {
    fontSize: 13,
    lineHeight: 18,
  },
  linkButton: {
    borderWidth: 1,
    borderRadius: 16,
    minHeight: 58,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  linkTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  linkSubtitle: {
    marginTop: 2,
    fontSize: 12,
  },
  linkChevron: {
    fontSize: 24,
    fontWeight: '700',
    lineHeight: 24,
  },
});
