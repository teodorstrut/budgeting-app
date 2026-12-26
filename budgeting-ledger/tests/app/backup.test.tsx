/**
 * Backup and restore screen (app/backup.tsx) with the real service and database; only the system file
 * dialogs are replaced. Specification: docs/v2/tech/phase-1-backup.md 5.1 to 5.3, 7 and 8.2.
 */
import React from 'react';
import { Alert, Platform, Text } from 'react-native';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import Backup from '@/app/backup';
import { useTheme } from '@/providers/ThemeProvider';
import { pickBackupFile, saveBackupFile } from '@/services/backupFiles';
import { backupService } from '@/services/backupService';
import { BACKUP_REJECTION_MESSAGES, type BackupRejectionReason } from '@/utils/backupFormat';
import db from '@/database/connection';
import { freshDb, injectFault } from '../support/db';
import { snapshotDb, snapshotWholeDb } from '../support/backupAssertions';
import { makeTransaction } from '../support/factories';
import { loadBaseline } from '../support/fixtures/baseline';
import { router, resetRouter } from '../support/router';
import { renderWithTheme } from '../support/render';

jest.mock('expo-router', () => require('@/tests/support/router').expoRouterMock);
jest.mock('@/services/backupFiles', () => ({ saveBackupFile: jest.fn(), pickBackupFile: jest.fn() }));

const save = jest.mocked(saveBackupFile);
const pick = jest.mocked(pickBackupFile);
const NOTHING_CHANGED = /Nothing on this phone was changed\.$/;

/** Shows which colour scheme the provider has now. */
const Scheme = () => <Text testID="scheme">{useTheme().colorScheme}</Text>;
const renderScreen = (scheme: 'light' | 'dark' = 'dark') =>
  renderWithTheme(<><Backup /><Scheme /></>, { scheme });

const press = (testID: string) => fireEvent.press(screen.getByTestId(testID));
/** The texts inside an element, in order, without its icon (whose children are a list). */
const textOf = (testID: string): string[] =>
  within(screen.getByTestId(testID)).getAllByText(/./).map((node) => node.props.children).filter((text) => typeof text === 'string');
/** Taps without waiting for the action to end, as often as asked, before the screen has drawn again. */
const tapQuickly = async (testID: string, times: number) => {
  const { onClick } = screen.getByTestId(testID).props;
  await act(async () => {
    for (let i = 0; i < times; i += 1) onClick({ nativeEvent: {}, stopPropagation: () => {}, persist: () => {} });
  });
};

/** A backup of the baseline (7 categories, 3 budgets, 40 transactions, day 15, light), then a phone with other data. */
const backupThenOtherPhone = (theme: 'light' | null = 'light'): string => {
  loadBaseline({ monthStartDay: 15, theme });
  const { text } = backupService.createBackup(new Date('2026-11-28T09:00:00.000Z')); // the 28th in all three test time zones
  freshDb();
  makeTransaction({ note: 'on the phone now' });
  return text;
};
const openConfirm = async (text: string) => {
  pick.mockResolvedValue({ status: 'picked', name: 'my-backup.json', text });
  await renderScreen();
  await press('backup-import');
  await screen.findByTestId('backup-confirm');
};

let alert: jest.SpyInstance;

beforeEach(() => {
  freshDb({ seed: false });
  resetRouter();
  save.mockReset();
  pick.mockReset();
  alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

describe('Backup screen: ready', () => {
  it('explains both actions, warns about the file and says what is left out', async () => {
    await renderScreen();
    expect(screen.getByText('Backup and restore')).toBeTruthy();
    expect(screen.getByText('Export to a file')).toBeTruthy();
    expect(screen.getByText('Replaces everything on this phone with what is in a backup file.')).toBeTruthy();
    expect(screen.getByText('The file is not protected')).toBeTruthy();
    expect(screen.getByText('It contains your whole financial history. Anyone who gets it can read it. Keep it somewhere private, and delete it when you no longer need it.')).toBeTruthy();
    expect(screen.getByText('Google Sheets settings, and anything that unlocks your data on this phone.')).toBeTruthy();
    expect(screen.queryByTestId('backup-error')).toBeNull();
  });

  it('goes back to Settings', async () => {
    await renderScreen('light');
    await fireEvent.press(screen.getByLabelText('Go back'));
    expect(router.back).toHaveBeenCalledTimes(1);
  });

  it('is not there on the web', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    await renderScreen();
    expect(screen.queryByTestId('backup-export')).toBeNull();
    expect(screen.queryByText('Backup and restore')).toBeNull();
  });
});

describe('Backup screen: export', () => {
  it('saves the file and shows the name it got and what is in it', async () => {
    save.mockResolvedValue({ status: 'saved', name: 'backup (1).json' });
    await renderScreen();
    loadBaselineOver({ monthStartDay: 15 });
    await press('backup-export');
    expect(await screen.findByText('Backup saved')).toBeTruthy();
    const [name, text] = save.mock.calls[0];
    expect(name).toMatch(/^budgeting-ledger-backup-\d{4}-\d{2}-\d{2}\.json$/);
    expect(backupService.previewImport(text)).toMatchObject({ ok: true, summary: { transactions: 40 } });
    expect(screen.getByTestId('backup-file-name')).toHaveTextContent('backup (1).json');
    ['7', '3', '40', '15', 'Dark'].forEach((value) => expect(screen.getByText(value)).toBeTruthy());
    expect(screen.getByText('Unprotected file')).toBeTruthy();
    expect(screen.queryByTestId('backup-excluded')).toBeNull();
    await press('backup-done');
    expect(screen.getByTestId('backup-export')).toBeTruthy();
  });

  it.each([[1, '1 transaction from other people (Google Sheets) is not included.'], [2, '2 transactions from other people (Google Sheets) are not included.']])(
    'says so when %d transactions of other people are left out', async (count, message) => {
      save.mockResolvedValue({ status: 'saved', name: 'b.json' });
      for (let i = 0; i < count; i += 1) makeTransaction({ ownerKey: 'other', isReadOnly: 1 });
      await renderScreen();
      await press('backup-export');
      expect(textOf('backup-excluded')).toContain((await screen.findByText(message)).props.children);
    });

  it('stays as it was when the folder dialog is cancelled', async () => {
    save.mockResolvedValue({ status: 'cancelled' });
    await renderScreen();
    await press('backup-export');
    await screen.findByText('Export to a file');
    expect(screen.queryByTestId('backup-error')).toBeNull();
    expect(screen.queryByText('Backup saved')).toBeNull();
  });

  it('shows why it failed, and a new try clears the message', async () => {
    save.mockRejectedValueOnce(new Error('No space left on device')).mockResolvedValueOnce({ status: 'cancelled' });
    await renderScreen();
    await press('backup-export');
    await screen.findByTestId('backup-error');
    expect(textOf('backup-error')).toEqual(['The backup was not saved', 'No space left on device']);
    await press('backup-export');
    expect(screen.queryByTestId('backup-error')).toBeNull();
  });

  it('refuses to save data it could not import again', async () => {
    makeTransaction({ date: 'sometime' });
    await renderScreen();
    await press('backup-export');
    expect(await screen.findByText(/cannot be backed up \(transaction 1: date\)/)).toBeTruthy();
    expect(save).not.toHaveBeenCalled();
  });

  it('ignores taps while it is working', async () => {
    let finish: (result: { status: 'cancelled' }) => void = () => {};
    save.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    await renderScreen();
    await tapQuickly('backup-export', 2);
    expect(save).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Saving…')).toBeTruthy();
    expect(screen.getByTestId('backup-export')).toBeDisabled();
    expect(screen.getByTestId('backup-import')).toBeDisabled();
    await act(async () => finish({ status: 'cancelled' }));
    expect(screen.getByTestId('backup-export')).toBeEnabled();
  });
});

describe('Backup screen: choosing a file', () => {
  it('compares the file with the phone and has changed nothing yet', async () => {
    const text = backupThenOtherPhone();
    db.runSync(`INSERT INTO settings (key, value) VALUES ('monthStartDay', '15')`);
    await openConfirm(text);
    expect(screen.getByText('Import a backup')).toBeTruthy();
    expect(screen.getByTestId('backup-file-name')).toHaveTextContent('my-backup.json');
    expect(screen.getByText(/^Exported .*28.*2026|^Exported .*2026.*28/)).toBeTruthy();
    expect(textOf('backup-compare-Categories')).toEqual(['Categories', '7', '5']);
    expect(textOf('backup-compare-Budgets')).toEqual(['Budgets', '3', '0']);
    expect(textOf('backup-compare-Transactions')).toEqual(['Transactions', '40', '1']);
    expect(textOf('backup-compare-Month starts')).toEqual(['Month starts', 'day 15', 'day 15']);
    expect(textOf('backup-compare-Theme')).toEqual(['Theme', 'Light', 'Dark']);
    expect(screen.getByText(/^Transactions in the file: .*2023 to .*2024$/)).toBeTruthy();
    expect(screen.getByText(/^Now on this phone: 1 transaction, 5 categories, 0 budgets\. .*can't be undone.*Google Sheets connection is not changed\.$/)).toBeTruthy();
    expect(snapshotDb().transactions).toHaveLength(1);
  });

  it('has no date range for a backup without transactions', async () => {
    const { text } = backupService.createBackup();
    await openConfirm(text);
    expect(screen.queryByText(/Transactions in the file/)).toBeNull();
    expect(textOf('backup-compare-Theme')).toEqual(['Theme', 'System', 'Dark']);
  });

  it.each([['the Cancel button', () => press('backup-cancel')], ['the header', () => fireEvent.press(screen.getByLabelText('Go back'))]])(
    'changes nothing when cancelled with %s', async (_, cancel) => {
      const text = backupThenOtherPhone();
      await openConfirm(text);
      const before = snapshotWholeDb();
      await cancel();
      expect(screen.getByTestId('backup-import')).toBeTruthy();
      expect(router.back).not.toHaveBeenCalled();
      expect(snapshotWholeDb()).toEqual(before);
    });

  it('stays as it was when the file dialog is cancelled', async () => {
    pick.mockResolvedValue({ status: 'cancelled' });
    await renderScreen();
    await press('backup-import');
    await screen.findByText('Choose a file');
    expect(screen.queryByTestId('backup-error')).toBeNull();
  });

  it('shows a read error', async () => {
    pick.mockRejectedValue(new Error('The file is gone.'));
    await renderScreen();
    await press('backup-import');
    await screen.findByTestId('backup-error');
    expect(textOf('backup-error')).toEqual(['The file could not be read', 'The file is gone. Nothing on this phone was changed.']);
  });

  it('says that it is checking', async () => {
    pick.mockImplementation(() => new Promise(() => {}));
    await renderScreen();
    await tapQuickly('backup-import', 1);
    expect(screen.getByText('Checking the file…')).toBeTruthy();
    expect(screen.getByTestId('backup-export')).toBeDisabled();
  });
});

describe('Backup screen: a file that is refused', () => {
  const damaged = (change: (file: any) => void) => {
    const file = JSON.parse(backupService.createBackup().text);
    change(file);
    return JSON.stringify(file);
  };
  const texts: [BackupRejectionReason, () => string][] = [
    ['not-json', () => 'hello'],
    ['not-a-backup', () => '{}'],
    ['newer-version', () => damaged((f) => { f.formatVersion = 2; })],
    ['invalid-version', () => damaged((f) => { f.formatVersion = 'x'; })],
    ['counts-mismatch', () => damaged((f) => { f.counts.budgets = 5; })],
    ['invalid-data', () => damaged((f) => { f.settings.theme = 'blue'; })],
  ];

  it.each(texts)('%s: shows the reason and the detail, and changes nothing', async (reason, makeText) => {
    pick.mockResolvedValue({ status: 'picked', name: 'x', text: makeText() });
    await renderScreen();
    const before = snapshotWholeDb();
    await press('backup-import');
    await screen.findByText("Can't import this file");
    const [, message, detail] = textOf('backup-rejected');
    expect(message).toBe(BACKUP_REJECTION_MESSAGES[reason]);
    expect(message).toMatch(NOTHING_CHANGED);
    expect(detail).toMatch(/^Details: ./);
    expect(snapshotWholeDb()).toEqual(before);
  });

  it('shows a refusal that comes from reading the file, and goes back', async () => {
    pick.mockResolvedValue({ status: 'rejected', name: 'x', rejection: { ok: false, reason: 'too-large', detail: 'more than 50 MB' } });
    await renderScreen('light');
    await press('backup-import');
    expect(await screen.findByText(BACKUP_REJECTION_MESSAGES['too-large'])).toBeTruthy();
    await press('backup-back');
    expect(screen.getByTestId('backup-import')).toBeTruthy();
  });

  it('can go straight to another file', async () => {
    pick.mockResolvedValueOnce({ status: 'picked', name: 'x', text: 'hello' });
    await renderScreen();
    await press('backup-import');
    await screen.findByTestId('backup-rejected');
    pick.mockResolvedValueOnce({ status: 'cancelled' });
    await press('backup-choose-another');
    expect(await screen.findByTestId('backup-rejected')).toBeTruthy(); // cancelled: still here
    pick.mockResolvedValueOnce({ status: 'picked', name: 'y', text: backupService.createBackup().text });
    await press('backup-choose-another');
    expect(await screen.findByTestId('backup-confirm')).toBeTruthy();
  });
});

describe('Backup screen: restoring', () => {
  it('replaces everything, shows the restored theme and starts again at a fresh Ledger', async () => {
    await openConfirm(backupThenOtherPhone());
    expect(screen.getByTestId('scheme')).toHaveTextContent('dark');
    await press('backup-confirm');
    expect(screen.getByText('Restoring your data…')).toBeTruthy();
    expect(screen.queryByLabelText('Go back')).toBeNull();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/'));
    expect(router.dismissAll.mock.invocationCallOrder[0]).toBeLessThan(router.replace.mock.invocationCallOrder[0]);
    expect(alert).toHaveBeenCalledWith('Backup restored', 'Restored: 40 transactions, 7 categories, 3 budgets.');
    expect(screen.getByTestId('scheme')).toHaveTextContent('light');
    expect(snapshotDb().transactions).toHaveLength(40);
    expect(snapshotDb().settings).toEqual([{ key: 'monthStartDay', value: '15' }, { key: 'theme', value: 'light' }]);
  });

  it('follows the system theme again, without storing one, when the backup has none', async () => {
    await openConfirm(backupThenOtherPhone(null));
    await press('backup-confirm');
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(snapshotDb().settings).toEqual([{ key: 'monthStartDay', value: '15' }]);
  });

  it('works when it is the only screen', async () => {
    router.canDismiss.mockReturnValueOnce(false);
    await openConfirm(backupThenOtherPhone());
    await press('backup-confirm');
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/'));
    expect(router.dismissAll).not.toHaveBeenCalled();
  });

  it('restores once, however often it is tapped', async () => {
    const apply = jest.spyOn(backupService, 'applyImport');
    await openConfirm(backupThenOtherPhone());
    await tapQuickly('backup-confirm', 2);
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['busy', 'database is locked', (n: number) => n === 1],
    ['failed', 'disk full', (n: number) => n === 12],
  ] as const)('%s: says so, changes nothing and stays', async (reason, error, shouldFail) => {
    await openConfirm(backupThenOtherPhone());
    const before = snapshotWholeDb();
    const fault = injectFault(shouldFail, error);
    await press('backup-confirm');
    await screen.findByText("Couldn't restore the backup");
    fault.restore();
    expect(textOf('backup-rejected')).toEqual(['What went wrong', BACKUP_REJECTION_MESSAGES[reason], `Details: ${error}`]);
    expect(snapshotWholeDb()).toEqual(before);
    expect(router.replace).not.toHaveBeenCalled();
    expect(alert).not.toHaveBeenCalled();
  });
});

/** The baseline, on a database where the render helper has already stored the theme. */
function loadBaselineOver(settings: { monthStartDay: number }) {
  db.runSync(`DELETE FROM settings`);
  loadBaseline(settings);
}
