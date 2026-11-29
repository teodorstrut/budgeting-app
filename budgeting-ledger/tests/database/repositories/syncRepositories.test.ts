import db from '@/database/connection';
import { syncConfigRepository } from '@/database/repositories/syncConfigRepository';
import { syncDeletionRepository } from '@/database/repositories/syncDeletionRepository';
import { freshDb } from '@/tests/support/db';
import { freezeTime } from '@/tests/support/time';

describe('syncConfigRepository', () => {
  beforeEach(() => {
    freshDb({ seed: false });
  });

  it('returns null before anything is configured', () => {
    expect(syncConfigRepository.getGoogleConfig()).toBeNull();
  });

  it('inserts a first config with status "inactive" by default', () => {
    syncConfigRepository.upsertGoogleConfig({ spreadsheetId: 'sheet-1' });
    expect(syncConfigRepository.getGoogleConfig()).toMatchObject({
      provider: 'google',
      spreadsheetId: 'sheet-1',
      sheetName: undefined,
      lastSync: undefined,
      status: 'inactive',
    });
  });

  it('updates the single existing row and keeps fields that are not mentioned', () => {
    syncConfigRepository.upsertGoogleConfig({ spreadsheetId: 'sheet-1', sheetName: 'Tab', lastSync: '2026-03-01T00:00:00.000Z' });
    syncConfigRepository.upsertGoogleConfig({ lastSync: '2026-03-02T00:00:00.000Z' });
    expect(syncConfigRepository.getGoogleConfig()).toMatchObject({
      spreadsheetId: 'sheet-1',
      sheetName: 'Tab',
      lastSync: '2026-03-02T00:00:00.000Z',
    });
    expect(db.getFirstSync('SELECT COUNT(*) AS c FROM sync_configs')).toEqual({ c: 1 });
  });

  it('clears a field that is mentioned with undefined', () => {
    syncConfigRepository.upsertGoogleConfig({ spreadsheetId: 'sheet-1', sheetName: 'Tab' });
    syncConfigRepository.upsertGoogleConfig({ spreadsheetId: undefined });
    expect(syncConfigRepository.getGoogleConfig()).toMatchObject({ spreadsheetId: undefined, sheetName: 'Tab' });
  });

  it('clears the sheet name or last sync time when they are given as undefined or null, and keeps them when left out', () => {
    syncConfigRepository.upsertGoogleConfig({ spreadsheetId: 's', sheetName: 'Tab', lastSync: '2026-03-01T00:00:00.000Z' });
    syncConfigRepository.upsertGoogleConfig({ spreadsheetId: 's2' }); // sheet name and last sync left out: kept
    expect(syncConfigRepository.getGoogleConfig()).toMatchObject({ spreadsheetId: 's2', sheetName: 'Tab', lastSync: '2026-03-01T00:00:00.000Z' });
    syncConfigRepository.upsertGoogleConfig({ sheetName: undefined, lastSync: undefined });
    expect(syncConfigRepository.getGoogleConfig()).toMatchObject({ sheetName: undefined, lastSync: undefined });
    syncConfigRepository.upsertGoogleConfig({ sheetName: 'Tab2', lastSync: '2026-04-01T00:00:00.000Z' });
    syncConfigRepository.upsertGoogleConfig({ sheetName: null as any, lastSync: null as any });
    expect(syncConfigRepository.getGoogleConfig()).toMatchObject({ sheetName: undefined, lastSync: undefined });
  });

  it('keeps the old status when none is given, and changes it with setGoogleStatus', () => {
    syncConfigRepository.setGoogleStatus('active' as any);
    syncConfigRepository.upsertGoogleConfig({ sheetName: 'Tab' });
    expect(syncConfigRepository.getGoogleConfig()?.status).toBe('active');
    syncConfigRepository.setGoogleStatus('error' as any);
    expect(syncConfigRepository.getGoogleConfig()?.status).toBe('error');
  });

  it('reads a NULL status as "inactive"', () => {
    db.runSync(`INSERT INTO sync_configs (provider, status) VALUES ('google', NULL)`);
    expect(syncConfigRepository.getGoogleConfig()?.status).toBe('inactive');
  });
});

describe('syncDeletionRepository', () => {
  beforeEach(() => {
    freshDb({ seed: false });
  });

  it('records a deletion', () => {
    syncDeletionRepository.recordTransactionDeletion(5, '2026-03-10T00:00:00.000Z');
    expect(syncDeletionRepository.getDeletedSince('2026-01-01T00:00:00.000Z')).toEqual([
      { transactionId: 5, deletedAt: '2026-03-10T00:00:00.000Z' },
    ]);
  });

  it('records the same transaction twice as one row with the latest time', () => {
    syncDeletionRepository.recordTransactionDeletion(5, '2026-03-10T00:00:00.000Z');
    syncDeletionRepository.recordTransactionDeletion(5, '2026-03-12T00:00:00.000Z');
    expect(syncDeletionRepository.getDeletedSince('2026-01-01T00:00:00.000Z')).toEqual([
      { transactionId: 5, deletedAt: '2026-03-12T00:00:00.000Z' },
    ]);
  });

  it('getDeletedSince returns only later deletions (strictly after), oldest first', () => {
    syncDeletionRepository.recordTransactionDeletion(3, '2026-03-12T00:00:00.000Z');
    syncDeletionRepository.recordTransactionDeletion(1, '2026-03-10T00:00:00.000Z');
    syncDeletionRepository.recordTransactionDeletion(2, '2026-03-11T00:00:00.000Z');
    const ids = syncDeletionRepository.getDeletedSince('2026-03-10T00:00:00.000Z').map((r) => r.transactionId);
    expect(ids).toEqual([2, 3]);
  });

  it('purgeOldTombstones removes rows older than the given number of days and keeps newer ones', () => {
    freezeTime(2026, 6, 1, 12, 0, 0);
    const daysAgo = (n: number) => new Date(Date.now() - n * 86400000).toISOString();
    syncDeletionRepository.recordTransactionDeletion(1, daysAgo(100));
    syncDeletionRepository.recordTransactionDeletion(2, daysAgo(91));
    syncDeletionRepository.recordTransactionDeletion(3, daysAgo(89));
    syncDeletionRepository.recordTransactionDeletion(4, daysAgo(1));
    syncDeletionRepository.purgeOldTombstones(90);
    const left = syncDeletionRepository.getDeletedSince('2000-01-01T00:00:00.000Z').map((r) => r.transactionId);
    expect(left).toEqual([3, 4]);
  });

  it('purgeOldTombstones with nothing to purge changes nothing', () => {
    freezeTime(2026, 6, 1);
    syncDeletionRepository.recordTransactionDeletion(1, new Date().toISOString());
    syncDeletionRepository.purgeOldTombstones(30);
    expect(syncDeletionRepository.getDeletedSince('2000-01-01T00:00:00.000Z')).toHaveLength(1);
  });
});
