import { hexToBytes } from '@noble/hashes/utils.js';
import { isAmount, isDate, isEntryType, isId, isObject, isTextOrNull, type EntryType } from '../../utils/validators';
import { decryptText, encryptText, NewerFormatError } from './encryption';

/**
 * What the encrypted part of a shared transaction and category holds. Data from the cloud was written by
 * another phone, so it is checked as strictly as a backup file.
 */
export interface SharedTransaction {
  amount: number;
  type: EntryType;
  /** The cloud id of the shared category. */
  categoryId: string;
  note: string | null;
  date: string;
  /** The number and creation time on the phone that wrote it: they find it again after a restore. */
  localId: number;
  createdAt: string | null;
  /** When it was last changed, by that phone's clock, as `Date.toISOString()` writes it. */
  changedAt: string;
}

export interface SharedCategory {
  emoji: string | null;
  name: string;
  type: EntryType;
  budget: number | null;
}

/** `newer`: a newer version of the app wrote it. `damaged`: anything else. Skip it, and go on with the rest. */
export type Opened<T> = { ok: true; value: T } | { ok: false; reason: 'newer' | 'damaged' };

/** The longest encrypted text the security rules accept. */
const MAX_TRANSACTION = 8000;
const MAX_CATEGORY = 4000;

/** The text is longer than the cloud accepts, in practice because of a very long note or name. */
export class RecordTooLongError extends Error {
  constructor() {
    super('This is too long to be shared.');
  }
}

const transactionPlace = (uid: string, remoteId: string) => `entries/${uid}/transactions/${remoteId}`;
const categoryPlace = (remoteId: string) => `categories/${remoteId}`;

const isInstant = (value: unknown): value is string =>
  isDate(value) && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value);

const encrypt = (key: string, place: string, record: object, max: number): string => {
  const text = encryptText(hexToBytes(key), place, JSON.stringify(record));
  if (text.length > max) throw new RecordTooLongError();
  return text;
};

const open = <T>(key: string, place: string, text: string, read: (record: Record<string, unknown>) => T | null): Opened<T> => {
  try {
    const record: unknown = JSON.parse(decryptText(hexToBytes(key), place, text));
    const value = isObject(record) ? read(record) : null;
    return value ? { ok: true, value } : { ok: false, reason: 'damaged' };
  } catch (error) {
    return { ok: false, reason: error instanceof NewerFormatError ? 'newer' : 'damaged' };
  }
};

/** Every field is named, so nothing else can get into the cloud. */
export const encryptTransaction = (key: string, uid: string, remoteId: string, t: SharedTransaction): string => {
  const { amount, type, categoryId, note, date, localId, createdAt, changedAt } = t;
  const record: SharedTransaction = { amount, type, categoryId, note, date, localId, createdAt, changedAt };
  return encrypt(key, transactionPlace(uid, remoteId), record, MAX_TRANSACTION);
};

export const decryptTransaction = (key: string, uid: string, remoteId: string, text: string): Opened<SharedTransaction> =>
  open(key, transactionPlace(uid, remoteId), text, ({ amount, type, categoryId, note, date, localId, createdAt, changedAt }) =>
    isAmount(amount) && isEntryType(type) && typeof categoryId === 'string' && categoryId !== '' && isTextOrNull(note) &&
    isDate(date) && isId(localId) && isTextOrNull(createdAt) && isInstant(changedAt)
      ? { amount, type, categoryId, note, date, localId, createdAt, changedAt }
      : null
  );

export const encryptCategory = (key: string, remoteId: string, { emoji, name, type, budget }: SharedCategory): string => {
  const record: SharedCategory = { emoji, name, type, budget };
  return encrypt(key, categoryPlace(remoteId), record, MAX_CATEGORY);
};

export const decryptCategory = (key: string, remoteId: string, text: string): Opened<SharedCategory> =>
  open(key, categoryPlace(remoteId), text, ({ emoji, name, type, budget }) =>
    isTextOrNull(emoji) && typeof name === 'string' && name.trim() !== '' && isEntryType(type) && (budget === null || isAmount(budget))
      ? { emoji, name, type, budget }
      : null
  );
