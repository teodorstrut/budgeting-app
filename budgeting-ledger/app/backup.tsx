import React, { useRef, useState } from 'react';
import { ActivityIndicator, Alert, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Header } from '../components/layout/Header';
import { Card } from '../components/ui/Card';
import { useTheme } from '../providers/ThemeProvider';
import { pickBackupFile, saveBackupFile } from '../services/backupFiles';
import { backupService, type CurrentSummary } from '../services/backupService';
import { useSharedStyles } from '../theme/styles';
import {
  BACKUP_REJECTION_MESSAGES,
  type BackupFile,
  type BackupRejection,
  type BackupSettings,
  type BackupSummary,
} from '../utils/backupFormat';
import { parseMaybeDate } from '../utils/formatting';

type IconName = React.ComponentProps<typeof FontAwesome>['name'];

type Stage =
  | { name: 'ready' }
  | { name: 'saved'; fileName: string; summary: BackupSummary; excluded: number }
  | { name: 'confirm'; fileName: string; file: BackupFile; summary: BackupSummary; current: CurrentSummary }
  | { name: 'restoring' }
  | { name: 'rejected'; title: string; rejection: BackupRejection };

type StageOf<Name extends Stage['name']> = Extract<Stage, { name: Name }>;

const READY: Stage = { name: 'ready' };
const KEEP_PRIVATE = 'Anyone who gets it can read it. Keep it somewhere private, and delete it when you no longer need it.';
const ERROR_COLOR = { dark: '#ffb4ab', light: '#b3261e' };
// Long enough for "Restoring" to be drawn: the restore itself blocks the screen until it is done.
const DRAW_MS = 50;

const plural = (count: number, one: string, many: string = `${one}s`) =>
  `${count.toLocaleString()} ${count === 1 ? one : many}`;

const listCounts = (c: { transactions: number; categories: number; budgets: number }) =>
  `${plural(c.transactions, 'transaction')}, ${plural(c.categories, 'category', 'categories')}, ${plural(c.budgets, 'budget')}`;

const formatDay = (iso: string) =>
  parseMaybeDate(iso)?.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

const themeName = (theme: BackupSettings['theme']) => ({ light: 'Light', dark: 'Dark', system: 'System' })[theme ?? 'system'];

interface ButtonProps {
  label: string;
  onPress: () => void;
  testID: string;
  kind?: 'primary' | 'secondary' | 'danger';
  disabled?: boolean;
}

function Button({ label, onPress, testID, kind = 'primary', disabled = false }: ButtonProps) {
  const { theme, colorScheme } = useTheme();
  const shared = useSharedStyles();
  const c = theme.colors;
  const look = {
    primary: { box: { backgroundColor: c.primary, borderColor: c.primary }, text: c.onPrimary },
    secondary: { box: { borderColor: c.outline }, text: c.primary },
    danger: { box: { borderColor: ERROR_COLOR[colorScheme] }, text: ERROR_COLOR[colorScheme] },
  }[kind];
  return (
    <TouchableOpacity
      style={[shared.buttons.primaryLarge, styles.button, look.box, disabled && styles.disabled]}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.8}
      accessibilityRole="button"
      testID={testID}
    >
      <Text style={[shared.buttons.primaryLargeText, styles.buttonText, { color: look.text }]}>{label}</Text>
    </TouchableOpacity>
  );
}

type Tone = 'warning' | 'error' | 'neutral' | 'good';

const useToneColor = (tone: Tone) => {
  const { theme, colorScheme } = useTheme();
  const { secondary, outline, primary } = theme.colors;
  return { warning: secondary, error: ERROR_COLOR[colorScheme], neutral: outline, good: primary }[tone];
};

interface BannerProps {
  tone: Tone;
  title: string;
  text: string;
  detail?: string;
  testID?: string;
}

function Banner({ tone, title, text, detail, testID }: BannerProps) {
  const { colors: c } = useTheme().theme;
  const color = useToneColor(tone);
  return (
    <View style={[styles.banner, { borderColor: `${color}5C`, backgroundColor: `${color}1A` }]} testID={testID}>
      <FontAwesome name={tone === 'neutral' ? 'info-circle' : 'exclamation-triangle'} size={18} color={color} style={styles.bannerIcon} />
      <View style={styles.grow}>
        <Text style={[styles.bannerTitle, { color: c.onSurface }]}>{title}</Text>
        <Text style={[styles.bannerText, { color: c.onSurface }]}>{text}</Text>
        {detail && <Text style={[styles.small, styles.detail, { color: c.onSurfaceVariant }]}>{detail}</Text>}
      </View>
    </View>
  );
}

function Hero({ icon, tone, title, lead }: { icon: IconName; tone: Tone; title: string; lead: string }) {
  const { colors: c } = useTheme().theme;
  const color = useToneColor(tone);
  return (
    <View style={styles.hero}>
      <View style={[styles.heroIcon, { backgroundColor: `${color}1F` }]}>
        <FontAwesome name={icon} size={40} color={color} />
      </View>
      <Text style={[styles.heroTitle, { color: c.onSurface }]}>{title}</Text>
      <Text style={[styles.lead, styles.centered, { color: c.onSurfaceVariant }]}>{lead}</Text>
    </View>
  );
}

function ActionCard({ icon, title, text, children }: { icon: IconName; title: string; text: string; children: React.ReactNode }) {
  const { colors: c } = useTheme().theme;
  return (
    <Card>
      <View style={styles.row}>
        <View style={[styles.actionIcon, { backgroundColor: c.surfaceContainerHighest }]}>
          <FontAwesome name={icon} size={20} color={c.primary} />
        </View>
        <View style={styles.grow}>
          <Text style={[styles.title, { color: c.onSurface }]}>{title}</Text>
          <Text style={[styles.small, { color: c.onSurfaceVariant }]}>{text}</Text>
        </View>
      </View>
      {children}
    </Card>
  );
}

function FileName({ name, note }: { name: string; note?: string }) {
  const { colors: c } = useTheme().theme;
  return (
    <View style={styles.row}>
      <FontAwesome name="file-text-o" size={20} color={c.primary} />
      <View style={styles.grow}>
        <Text style={[styles.fileName, { color: c.onSurface }]} testID="backup-file-name">{name}</Text>
        {note && <Text style={[styles.small, { color: c.onSurfaceVariant }]}>{note}</Text>}
      </View>
    </View>
  );
}

function SavedView({ stage, onDone }: { stage: StageOf<'saved'>; onDone: () => void }) {
  const { colors: c } = useTheme().theme;
  const shared = useSharedStyles();
  const { fileName, summary, excluded } = stage;
  const facts = [
    ['Categories', summary.categories.toLocaleString()],
    ['Budgets', summary.budgets.toLocaleString()],
    ['Transactions', summary.transactions.toLocaleString()],
    ['Month starts on day', String(summary.monthStartDay)],
    ['Theme', themeName(summary.theme)],
  ];
  return (
    <>
      <Hero icon="check" tone="good" title="Backup saved" lead="Your data is in one file. Store it where only you can reach it." />
      <Card>
        <FileName name={fileName} />
        <View style={[styles.divider, { backgroundColor: c.outlineVariant }]} />
        {facts.map(([label, value]) => (
          <View key={label} style={shared.containers.rowBetween}>
            <Text style={[styles.fact, { color: c.onSurfaceVariant }]}>{label}</Text>
            <Text style={[styles.factValue, { color: c.onSurface }]}>{value}</Text>
          </View>
        ))}
      </Card>
      {excluded > 0 && (
        <Banner
          tone="neutral"
          title="Not everything is in the file"
          text={`${plural(excluded, 'transaction')} from other people (Google Sheets) ${excluded === 1 ? 'is' : 'are'} not included.`}
          testID="backup-excluded"
        />
      )}
      <Banner tone="warning" title="Unprotected file" text={KEEP_PRIVATE} />
      <Button label="Done" onPress={onDone} testID="backup-done" />
    </>
  );
}

function ConfirmView({ stage, onCancel, onConfirm }: { stage: StageOf<'confirm'>; onCancel: () => void; onConfirm: () => void }) {
  const { colors: c } = useTheme().theme;
  const shared = useSharedStyles();
  const { fileName, summary, current } = stage;
  const rows = [
    ['Categories', summary.categories.toLocaleString(), current.categories.toLocaleString()],
    ['Budgets', summary.budgets.toLocaleString(), current.budgets.toLocaleString()],
    ['Transactions', summary.transactions.toLocaleString(), current.transactions.toLocaleString()],
    ['Month starts', `day ${summary.monthStartDay}`, `day ${current.monthStartDay}`],
    ['Theme', themeName(summary.theme), themeName(current.theme)],
  ];
  const head = [styles.cell, shared.text.uppercaseLabel, { color: c.onSurfaceVariant }];
  return (
    <>
      <Card>
        <FileName name={fileName} note={`Exported ${formatDay(summary.exportedAt)}`} />
      </Card>
      <Card>
        <View style={styles.row}>
          <Text style={head} />
          <Text style={head}>In the file</Text>
          <Text style={head}>On this phone</Text>
        </View>
        {rows.map(([label, inFile, onPhone]) => (
          <View key={label} style={styles.row} testID={`backup-compare-${label}`}>
            <Text style={[styles.cell, { color: c.onSurfaceVariant }]}>{label}</Text>
            <Text style={[styles.cell, styles.cellValue, { color: inFile === onPhone ? c.onSurface : c.secondary }]}>{inFile}</Text>
            <Text style={[styles.cell, styles.cellValue, { color: c.onSurface }]}>{onPhone}</Text>
          </View>
        ))}
        {summary.firstDate && summary.lastDate && (
          <Text style={[styles.small, { color: c.onSurfaceVariant }]}>
            {`Transactions in the file: ${formatDay(summary.firstDate)} to ${formatDay(summary.lastDate)}`}
          </Text>
        )}
      </Card>
      <Banner
        tone="error"
        title="This replaces everything on this phone"
        text={`Now on this phone: ${listCounts(current)}. What is not in the file is deleted. This can't be undone. Your Google Sheets connection is not changed.`}
      />
      <Button label="Cancel" onPress={onCancel} testID="backup-cancel" />
      <Button label="Replace everything" onPress={onConfirm} testID="backup-confirm" kind="danger" />
    </>
  );
}

function BackupScreen() {
  const { theme, reloadColorScheme } = useTheme();
  const shared = useSharedStyles();
  const router = useRouter();
  const [stage, setStage] = useState<Stage>(READY);
  const [working, setWorking] = useState<'export' | 'import' | null>(null);
  const [error, setError] = useState<{ title: string; message: string } | null>(null);
  // State arrives a render later; a fast second tap must already find this set.
  const isBusy = useRef(false);
  const c = theme.colors;

  /** One action at a time. A failure is shown and leaves everything as it was. */
  const run = async (action: 'export' | 'import', failure: { title: string; ending: string }, work: () => Promise<void>) => {
    if (isBusy.current) return;
    isBusy.current = true;
    setWorking(action);
    setError(null);
    try {
      await work();
    } catch (e) {
      setStage(READY);
      setError({ title: failure.title, message: `${(e as Error).message}${failure.ending}` });
    } finally {
      isBusy.current = false;
      setWorking(null);
    }
  };

  const handleExport = () =>
    run('export', { title: 'The backup was not saved', ending: '' }, async () => {
      const backup = backupService.createBackup();
      const result = await saveBackupFile(backup.name, backup.text);
      if (result.status === 'saved') {
        setStage({ name: 'saved', fileName: result.name, summary: backup.summary, excluded: backup.excludedTransactions });
      }
    });

  const handleChooseFile = () =>
    run('import', { title: 'The file could not be read', ending: ' Nothing on this phone was changed.' }, async () => {
      const picked = await pickBackupFile();
      if (picked.status === 'cancelled') return;
      const preview = picked.status === 'picked' ? backupService.previewImport(picked.text) : picked.rejection;
      setStage(
        preview.ok
          ? { name: 'confirm', fileName: picked.name, file: preview.file, summary: preview.summary, current: preview.current }
          : { name: 'rejected', title: "Can't import this file", rejection: preview }
      );
    });

  const handleRestore = (file: BackupFile) => {
    if (isBusy.current) return;
    isBusy.current = true;
    setStage({ name: 'restoring' });
    setTimeout(() => {
      const result = backupService.applyImport(file);
      isBusy.current = false;
      if (!result.ok) {
        setStage({ name: 'rejected', title: "Couldn't restore the backup", rejection: result });
        return;
      }
      reloadColorScheme();
      // Start over with a fresh Ledger: the screens underneath still hold the replaced data.
      if (router.canDismiss()) router.dismissAll();
      router.replace('/');
      Alert.alert('Backup restored', `Restored: ${listCounts(file.counts)}.`);
    }, DRAW_MS);
  };

  return (
    <View style={[shared.containers.flex1, { backgroundColor: c.surface }]}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <Header
          title={stage.name === 'confirm' || stage.name === 'rejected' ? 'Import a backup' : 'Backup and restore'}
          titleStyle={styles.headerTitle}
          showBackButton={stage.name !== 'restoring'}
          onBackPress={() => (stage.name === 'ready' ? router.back() : setStage(READY))}
        />

        <View style={styles.content}>
          {stage.name === 'ready' && (
            <>
              <Text style={[styles.lead, { color: c.onSurfaceVariant }]}>Keep a copy of everything on this phone, or bring a copy back.</Text>
              {error && <Banner tone="error" title={error.title} text={error.message} testID="backup-error" />}
              <ActionCard icon="upload" title="Export all data" text="Categories, budgets, transactions, month start day and theme, in one file.">
                <Button
                  label={working === 'export' ? 'Saving…' : 'Export to a file'}
                  onPress={handleExport}
                  disabled={working !== null}
                  testID="backup-export"
                />
              </ActionCard>
              <ActionCard icon="download" title="Import from a file" text="Replaces everything on this phone with what is in a backup file.">
                <Button
                  label={working === 'import' ? 'Checking the file…' : 'Choose a file'}
                  onPress={handleChooseFile}
                  disabled={working !== null}
                  kind="secondary"
                  testID="backup-import"
                />
              </ActionCard>
              <Banner tone="warning" title="The file is not protected" text={`It contains your whole financial history. ${KEEP_PRIVATE}`} />
              <Banner tone="neutral" title="Not included" text="Google Sheets settings, and anything that unlocks your data on this phone." />
            </>
          )}

          {stage.name === 'saved' && <SavedView stage={stage} onDone={() => setStage(READY)} />}

          {stage.name === 'confirm' && (
            <ConfirmView stage={stage} onCancel={() => setStage(READY)} onConfirm={() => handleRestore(stage.file)} />
          )}

          {stage.name === 'restoring' && (
            <View style={styles.hero} testID="backup-restoring">
              <ActivityIndicator size="large" color={c.primary} />
              <Text style={[styles.heroTitle, { color: c.onSurface }]}>Restoring your data…</Text>
            </View>
          )}

          {stage.name === 'rejected' && (
            <>
              <Hero icon="times-circle-o" tone="error" title={stage.title} lead="Your data is as it was." />
              <Banner
                tone="error"
                title="What went wrong"
                text={BACKUP_REJECTION_MESSAGES[stage.rejection.reason]}
                detail={`Details: ${stage.rejection.detail}`}
                testID="backup-rejected"
              />
              <Button label="Choose another file" onPress={handleChooseFile} disabled={working !== null} testID="backup-choose-another" />
              <Button label="Back" onPress={() => setStage(READY)} disabled={working !== null} kind="secondary" testID="backup-back" />
            </>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

/** Backups need the phone's file dialogs and a real database; the web version has neither. */
export default function Backup() {
  return Platform.OS === 'web' ? null : <BackupScreen />;
}

const styles = StyleSheet.create({
  scrollContent: { padding: 16, paddingBottom: 40 },
  headerTitle: { fontSize: 22 },
  content: { gap: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  grow: { flex: 1 },
  centered: { textAlign: 'center' },
  lead: { fontSize: 15, lineHeight: 22 },
  title: { fontSize: 16, fontWeight: '700', lineHeight: 22 },
  small: { fontSize: 13, lineHeight: 18 },
  actionIcon: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  button: { borderWidth: 1, minHeight: 52, paddingVertical: 14 },
  buttonText: { fontSize: 15 },
  disabled: { opacity: 0.5 },
  banner: { flexDirection: 'row', gap: 12, borderWidth: 1, borderRadius: 16, paddingVertical: 14, paddingHorizontal: 16 },
  bannerIcon: { marginTop: 2 },
  bannerTitle: { fontSize: 14, fontWeight: '700', lineHeight: 20 },
  bannerText: { fontSize: 14, lineHeight: 20 },
  detail: { marginTop: 8 },
  hero: { alignItems: 'center', gap: 12, paddingTop: 24, paddingBottom: 8 },
  heroIcon: { width: 88, height: 88, borderRadius: 44, alignItems: 'center', justifyContent: 'center' },
  heroTitle: { fontSize: 26, fontWeight: '700', textAlign: 'center' },
  fileName: { fontSize: 14, fontWeight: '600', lineHeight: 20 },
  divider: { height: 1 },
  fact: { fontSize: 15, lineHeight: 22 },
  factValue: { fontSize: 15, fontWeight: '700', lineHeight: 22 },
  cell: { flex: 1, fontSize: 14, lineHeight: 20 },
  cellValue: { fontWeight: '700' },
});
