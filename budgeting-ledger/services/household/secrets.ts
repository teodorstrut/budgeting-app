import * as SecureStore from 'expo-secure-store';

/**
 * What the household keeps in the phone's secure storage, and nowhere else: not in the database, not in a
 * backup, not in a log.
 */
const STORE_NAMES = {
  /** The household key. */
  key: 'household_key',
  /** The six words. Only on the owner's phone, because the owner can have them shown. */
  words: 'household_words',
  /** The secret half of the key pair, only while waiting for the owner's approval. */
  joiningKey: 'household_joining_key',
  /** The sign-in. */
  session: 'household_session',
} as const;

export type HouseholdSecret = keyof typeof STORE_NAMES;

export const householdSecrets = {
  get: (secret: HouseholdSecret): Promise<string | null> => SecureStore.getItemAsync(STORE_NAMES[secret]),

  set: (secret: HouseholdSecret, value: string): Promise<void> => SecureStore.setItemAsync(STORE_NAMES[secret], value),

  delete: (secret: HouseholdSecret): Promise<void> => SecureStore.deleteItemAsync(STORE_NAMES[secret]),

  /** Deletes all of them. If one fails the others still go, and the first error is passed on. */
  clear: async (): Promise<void> => {
    const results = await Promise.allSettled(Object.values(STORE_NAMES).map((name) => SecureStore.deleteItemAsync(name)));
    const failed = results.find((result) => result.status === 'rejected');
    if (failed) throw failed.reason;
  },
};
