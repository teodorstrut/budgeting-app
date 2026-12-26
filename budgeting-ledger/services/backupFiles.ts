import { Platform } from 'react-native';
import { Directory, File } from 'expo-file-system';
import { MAX_BACKUP_BYTES, type BackupRejection, type BackupRejectionReason } from '../utils/backupFormat';

/**
 * The system dialogs and file access for backups; the only place that uses expo-file-system.
 * Why it is done this way was found on a real Android 14: docs/v2/tech/phase-1-backup.md 12.2.
 */

// Android refuses saving in the storage root (where the picker opens the first time) and in Downloads.
const DOCUMENTS_URI = 'content://com.android.externalstorage.documents/document/primary%3ADocuments';

// The error code is shortened to something meaningless in release builds; only the message is stable.
const isCancel = (error: unknown): boolean => /cancell?ed by the user/i.test((error as Error).message);

/**
 * The name to show. expo-file-system takes it from the end of the file's address, and some providers put
 * an internal id there (Downloads: "msf:1000000018"). A real name has an extension.
 */
const shownName = ({ name }: File): string => (/\.\w+$/.test(name) ? name : 'Backup file');

export type SaveResult = { status: 'saved'; name: string } | { status: 'cancelled' };

export type PickResult =
  | { status: 'picked'; name: string; text: string }
  | { status: 'rejected'; name: string; rejection: BackupRejection }
  | { status: 'cancelled' };

/**
 * Asks for a folder and saves the text there. The file is read back, so "saved" means it is really
 * there. The returned name can differ from `name`: Android adds " (1)" when it is taken.
 */
export const saveBackupFile = async (name: string, text: string): Promise<SaveResult> => {
  let folder: Directory;
  try {
    folder = await Directory.pickDirectoryAsync(Platform.OS === 'android' ? DOCUMENTS_URI : undefined);
  } catch (error) {
    if (isCancel(error)) return { status: 'cancelled' };
    throw error;
  }

  const file = folder.createFile(name, 'application/json');
  try {
    await file.write(text);
    if ((await file.text()) !== text) throw new Error('The file could not be written completely.');
  } catch (error) {
    try {
      file.delete(); // do not leave half a backup behind that looks like a whole one
    } catch {
      // The reason the saving failed is the one worth reporting.
    }
    throw error;
  }
  return { status: 'saved', name: shownName(file) };
};

/** Asks for a file of any type (Android names JSON files inconsistently) and reads it as strict UTF-8. */
export const pickBackupFile = async (): Promise<PickResult> => {
  let file: File;
  try {
    // The newer pickFileAsync({...}) reports every error as "cancelled"; this form tells them apart.
    file = (await File.pickFileAsync(undefined, '*/*')) as File;
  } catch (error) {
    if (isCancel(error)) return { status: 'cancelled' };
    throw error;
  }

  const name = shownName(file);
  const reject = (reason: BackupRejectionReason, detail: string): PickResult => ({
    status: 'rejected',
    name,
    rejection: { ok: false, reason, detail },
  });
  if (file.size > MAX_BACKUP_BYTES) return reject('too-large', 'more than 50 MB');

  const bytes = await file.bytes();
  try {
    // file.text() would silently replace damaged characters. This also drops a byte-order mark.
    return { status: 'picked', name, text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
  } catch {
    return reject('not-json', 'the file is not UTF-8 text');
  }
};
