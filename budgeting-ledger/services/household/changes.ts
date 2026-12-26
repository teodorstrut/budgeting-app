/** Tells the screens that something about the household changed on this phone. */
let version = 0;
const listeners = new Set<() => void>();

export const householdChanges = {
  notify: (): void => {
    version += 1;
    listeners.forEach((listener) => listener());
  },
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  version: (): number => version,
};
