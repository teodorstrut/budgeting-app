Object.defineProperty(globalThis, 'fetch', { value: (globalThis as unknown as { nodeFetch: typeof fetch }).nodeFetch });
