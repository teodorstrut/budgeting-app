import * as SecureStore from 'expo-secure-store';
import { householdSecrets } from '@/services/household/secrets';

const mockStore = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (name: string) => mockStore.get(name) ?? null),
  setItemAsync: jest.fn(async (name: string, value: string) => void mockStore.set(name, value)),
  deleteItemAsync: jest.fn(async (name: string) => void mockStore.delete(name)),
}));

beforeEach(() => {
  mockStore.clear();
  mockStore.set('db_encryption_key', 'must stay');
});

it('keeps each secret under its own name, in secure storage', async () => {
  await householdSecrets.set('key', 'k');
  await householdSecrets.set('words', 'w');
  expect(await householdSecrets.get('key')).toBe('k');
  expect(await householdSecrets.get('session')).toBeNull();
  await householdSecrets.delete('key');
  expect(await householdSecrets.get('key')).toBeNull();
  expect(await householdSecrets.get('words')).toBe('w');
});

it('clears all of them, and never the key of the database', async () => {
  for (const secret of ['key', 'words', 'joiningKey', 'session'] as const) await householdSecrets.set(secret, 'x');
  expect(mockStore.size).toBe(5);
  await householdSecrets.clear();
  expect([...mockStore]).toEqual([['db_encryption_key', 'must stay']]);
});

it('goes on when one cannot be deleted, and reports it', async () => {
  for (const secret of ['key', 'words', 'session'] as const) await householdSecrets.set(secret, 'x');
  jest.mocked(SecureStore.deleteItemAsync).mockRejectedValueOnce(new Error('locked'));
  await expect(householdSecrets.clear()).rejects.toThrow('locked');
  expect([...mockStore.keys()]).toEqual(['db_encryption_key', 'household_key']);
});
