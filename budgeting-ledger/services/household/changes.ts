/** Tells the screens that something about the household changed on this phone. */
let version = 0;
let requests = 0;
const listeners = new Set<() => void>();

const notify = (): void => {
  version += 1;
  listeners.forEach((listener) => listener());
};

export const householdChanges = {
  notify,
  /** How many people were waiting for the owner's answer at the last look. Not stored: the next look finds them again. */
  setRequests: (count: number): void => {
    requests = count;
    notify();
  },
  requests: (): number => requests,
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  version: (): number => version,
};
