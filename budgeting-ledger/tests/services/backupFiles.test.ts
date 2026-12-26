/**
 * Saving and picking the backup file (services/backupFiles.ts) against a mocked expo-file-system.
 * The mocked behaviour is what the spike found on Android 14 (phase-1-backup.md 12.2).
 */
import { Platform } from 'react-native';
import { Directory, File } from 'expo-file-system';
import { pickBackupFile, saveBackupFile } from '@/services/backupFiles';
import { MAX_BACKUP_BYTES } from '@/utils/backupFormat';

jest.mock('expo-file-system', () => ({
  Directory: { pickDirectoryAsync: jest.fn() },
  File: { pickFileAsync: jest.fn() },
}));

const pickDirectory = jest.mocked(Directory.pickDirectoryAsync);
const pickFile = File.pickFileAsync as unknown as jest.Mock;
const CANCELLED = new Error('The file picker was cancelled by the user');

/** A file that keeps what was written, like the real one. */
const fakeFile = (overrides: Record<string, unknown> = {}) => {
  let content = '';
  return {
    name: 'saved.json',
    write: jest.fn(async (text: string) => { content = text; }),
    text: jest.fn(async () => content),
    delete: jest.fn(),
    ...overrides,
  };
};
const folderWith = (file: unknown) => {
  const createFile = jest.fn(() => file);
  pickDirectory.mockResolvedValue({ createFile } as unknown as Directory);
  return createFile;
};
const pickedFile = (content: string | Uint8Array, overrides: Record<string, unknown> = {}) => {
  const bytes = typeof content === 'string' ? new Uint8Array(Buffer.from(content, 'utf8')) : content;
  pickFile.mockResolvedValue({ name: 'b.json', size: bytes.length, bytes: jest.fn(async () => bytes), ...overrides });
};

beforeEach(() => {
  pickDirectory.mockReset();
  pickFile.mockReset();
});

describe('saveBackupFile', () => {
  it('writes the text to a JSON file in the chosen folder and reports the name the file really got', async () => {
    const file = fakeFile({ name: 'backup (1).json' });
    const createFile = folderWith(file);
    expect(await saveBackupFile('backup.json', 'ăé🍎')).toEqual({ status: 'saved', name: 'backup (1).json' });
    expect(createFile).toHaveBeenCalledWith('backup.json', 'application/json');
    expect(file.write).toHaveBeenCalledWith('ăé🍎');
    expect(file.delete).not.toHaveBeenCalled();
  });

  it('does not show an internal id as the name', async () => {
    folderWith(fakeFile({ name: 'msf:1000000018' }));
    expect(await saveBackupFile('b.json', 'x')).toEqual({ status: 'saved', name: 'Backup file' });
  });

  it('opens in Documents on Android, because Android refuses the storage root and Downloads', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    folderWith(fakeFile());
    await saveBackupFile('b.json', 'x');
    expect(pickDirectory).toHaveBeenCalledWith('content://com.android.externalstorage.documents/document/primary%3ADocuments');
  });

  it('names no start folder elsewhere', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    folderWith(fakeFile());
    await saveBackupFile('b.json', 'x');
    expect(pickDirectory).toHaveBeenCalledWith(undefined);
  });

  it('is cancelled quietly', async () => {
    pickDirectory.mockRejectedValue(CANCELLED);
    expect(await saveBackupFile('b.json', 'x')).toEqual({ status: 'cancelled' });
  });

  it('does not mistake another picker error for a cancel', async () => {
    pickDirectory.mockRejectedValue(new Error('No app can open this'));
    await expect(saveBackupFile('b.json', 'x')).rejects.toThrow('No app can open this');
  });

  it('passes on an error from creating the file', async () => {
    pickDirectory.mockResolvedValue({ createFile: () => { throw new Error('folder gone'); } } as unknown as Directory);
    await expect(saveBackupFile('b.json', 'x')).rejects.toThrow('folder gone');
  });

  it('removes the partial file and reports the reason when writing fails', async () => {
    const file = fakeFile({ write: jest.fn(async () => { throw new Error('No space left on device'); }) });
    folderWith(file);
    await expect(saveBackupFile('b.json', 'x')).rejects.toThrow('No space left on device');
    expect(file.delete).toHaveBeenCalledTimes(1);
  });

  it('reads the file back, and removes it when it is not what was written', async () => {
    const file = fakeFile({ text: jest.fn(async () => 'x cut') });
    folderWith(file);
    await expect(saveBackupFile('b.json', 'x cut off')).rejects.toThrow('The file could not be written completely.');
    expect(file.delete).toHaveBeenCalledTimes(1);
  });

  it('still reports the first error when the partial file cannot be removed', async () => {
    folderWith(fakeFile({
      write: jest.fn(async () => { throw new Error('No space left on device'); }),
      delete: jest.fn(() => { throw new Error('not allowed'); }),
    }));
    await expect(saveBackupFile('b.json', 'x')).rejects.toThrow('No space left on device');
  });
});

describe('pickBackupFile', () => {
  it('returns the name and the text of the chosen file, whatever its type', async () => {
    pickedFile('{"a":"ăé🍎"}');
    expect(await pickBackupFile()).toEqual({ status: 'picked', name: 'b.json', text: '{"a":"ăé🍎"}' });
    expect(pickFile).toHaveBeenCalledWith(undefined, '*/*');
  });

  it('is cancelled quietly', async () => {
    pickFile.mockRejectedValue(CANCELLED);
    expect(await pickBackupFile()).toEqual({ status: 'cancelled' });
  });

  it('does not mistake another picker error for a cancel', async () => {
    pickFile.mockRejectedValue(new Error('No app can open this'));
    await expect(pickBackupFile()).rejects.toThrow('No app can open this');
  });

  it.each([
    ['msf:1000000018', 'Backup file'],
    ['document:42', 'Backup file'],
    ['', 'Backup file'],
    ['budgeting-ledger-backup-2026-12-26 (1).json', 'budgeting-ledger-backup-2026-12-26 (1).json'],
    ['notes.TXT', 'notes.TXT'],
  ])('shows "%s" as "%s"', async (name, shown) => {
    pickedFile('{}', { name });
    expect(await pickBackupFile()).toMatchObject({ name: shown });
  });

  it('drops a byte-order mark', async () => {
    pickedFile('\uFEFF{}');
    expect(await pickBackupFile()).toMatchObject({ text: '{}' });
  });

  it('refuses invalid UTF-8 instead of replacing characters', async () => {
    pickedFile(new Uint8Array([0x22, 0xc3, 0x28, 0x22]));
    expect(await pickBackupFile()).toEqual({
      status: 'rejected', name: 'b.json', rejection: { ok: false, reason: 'not-json', detail: 'the file is not UTF-8 text' },
    });
  });

  it('refuses a file over the limit without reading it', async () => {
    const bytes = jest.fn();
    pickedFile('', { size: MAX_BACKUP_BYTES + 1, bytes });
    expect(await pickBackupFile()).toMatchObject({ status: 'rejected', rejection: { reason: 'too-large' } });
    expect(bytes).not.toHaveBeenCalled();
  });

  it('reads a file of exactly the limit', async () => {
    pickedFile('{}', { size: MAX_BACKUP_BYTES });
    expect(await pickBackupFile()).toMatchObject({ status: 'picked' });
  });

  it('passes on a read error', async () => {
    pickedFile('', { bytes: jest.fn(async () => { throw new Error('file is gone'); }) });
    await expect(pickBackupFile()).rejects.toThrow('file is gone');
  });
});
