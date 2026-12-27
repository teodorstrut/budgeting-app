import type { Persistence } from 'firebase/auth';

// Firebase has this only in its React Native build, and leaves it out of the types that TypeScript finds.
declare module 'firebase/auth' {
  export function getReactNativePersistence(storage: {
    getItem(key: string): Promise<string | null>;
    setItem(key: string, value: string): Promise<void>;
    removeItem(key: string): Promise<void>;
  }): Persistence;
}
