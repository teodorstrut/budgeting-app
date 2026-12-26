import { sessionStorage } from '@/services/household/sessionStorage';
import { secureStore, secureStoreMock } from '../../support/secureStore';

jest.mock('expo-secure-store', () => require('@/tests/support/secureStore').secureStoreMock);

const NAME = 'firebase:authUser:key:[household]';
beforeEach(() => secureStore.clear());

it('keeps several values with difficult names in one place', async () => {
  await Promise.all([sessionStorage.setItem(NAME, '{"uid":"ann"}'), sessionStorage.setItem('other', '1')]);
  expect([...secureStore.keys()]).toEqual(['household_session']);
  expect(await sessionStorage.getItem(NAME)).toBe('{"uid":"ann"}');
  expect(await sessionStorage.getItem('unknown')).toBeNull();
});

it('leaves nothing behind after the last value is gone', async () => {
  await sessionStorage.setItem(NAME, 'x');
  await Promise.all([sessionStorage.setItem('other', '1'), sessionStorage.removeItem(NAME), sessionStorage.removeItem('other')]);
  expect(secureStore.size).toBe(0);
});

it('treats damaged storage as not signed in', async () => {
  secureStore.set('household_session', 'not json');
  expect(await sessionStorage.getItem(NAME)).toBeNull();
  await sessionStorage.setItem(NAME, 'new');
  expect(await sessionStorage.getItem(NAME)).toBe('new');
});

it('goes on after a failure', async () => {
  jest.spyOn(secureStoreMock, 'setItemAsync').mockRejectedValueOnce(new Error('full'));
  await expect(sessionStorage.setItem(NAME, 'x')).rejects.toThrow('full');
  await sessionStorage.setItem(NAME, 'y');
  expect(await sessionStorage.getItem(NAME)).toBe('y');
});
