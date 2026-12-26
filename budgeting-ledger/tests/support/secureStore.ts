/** The phone's secure storage in memory: jest.mock('expo-secure-store', () => require('@/tests/support/secureStore').secureStoreMock); */
export const secureStore = new Map<string, string>();

const checked = (name: string): string => {
  // The real one refuses other characters.
  if (!/^[\w.-]+$/.test(name)) throw new Error(`Invalid key: ${name}`);
  return name;
};

export const secureStoreMock = {
  __esModule: true,
  getItemAsync: async (name: string) => secureStore.get(checked(name)) ?? null,
  setItemAsync: async (name: string, value: string) => void secureStore.set(checked(name), value),
  deleteItemAsync: async (name: string) => void secureStore.delete(checked(name)),
};
