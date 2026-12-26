import { householdSecrets } from './secrets';

/**
 * Where Firebase keeps the sign-in. It wants several named values, with names that the phone's secure storage
 * refuses, so all of them are one value there: "household_session". The reset finds and deletes just that one.
 */
const read = async (): Promise<Record<string, string>> => {
  try {
    return JSON.parse((await householdSecrets.get('session')) ?? '{}');
  } catch {
    // Unreadable is the same as not signed in.
    return {};
  }
};

// One change after the other. Side by side, the second one could bring back what the first one deleted.
let last: Promise<unknown> = Promise.resolve();
const change = (edit: (values: Record<string, string>) => void): Promise<void> => {
  const next = last.then(async () => {
    const values = await read();
    edit(values);
    if (Object.keys(values).length === 0) await householdSecrets.delete('session');
    else await householdSecrets.set('session', JSON.stringify(values));
  });
  last = next.catch(() => {});
  return next;
};

export const sessionStorage = {
  getItem: async (name: string): Promise<string | null> => {
    await last;
    return (await read())[name] ?? null;
  },
  setItem: (name: string, value: string): Promise<void> => change((values) => void (values[name] = value)),
  removeItem: (name: string): Promise<void> => change((values) => void delete values[name]),
};
