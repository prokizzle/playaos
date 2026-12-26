import { describe, expect, it } from 'vitest';

import { createChunkedStore, type SecureBackend } from './token-store';

function memoryBackend(): SecureBackend & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItemAsync: async (key) => data.get(key) ?? null,
    setItemAsync: async (key, value) => {
      data.set(key, value);
    },
    deleteItemAsync: async (key) => {
      data.delete(key);
    },
  };
}

describe('createChunkedStore', () => {
  it('splits long values across chunk keys and reads them back', async () => {
    const backend = memoryBackend();
    const store = createChunkedStore(backend, 4);
    await store.setItem('k', 'abcdefghij');
    expect([...backend.data.keys()]).toEqual(['k', 'k.1', 'k.2']);
    expect(await store.getItem('k')).toBe('abcdefghij');
  });

  it('drops stale tail chunks when a shorter value replaces a longer one', async () => {
    const backend = memoryBackend();
    const store = createChunkedStore(backend, 4);
    await store.setItem('k', 'abcdefghij');
    await store.setItem('k', 'xy');
    expect(await store.getItem('k')).toBe('xy');
    expect(backend.data.size).toBe(1);
  });

  it('stores an empty value and removes every chunk', async () => {
    const backend = memoryBackend();
    const store = createChunkedStore(backend, 4);
    await store.setItem('k', '');
    expect(await store.getItem('k')).toBe('');
    await store.setItem('k', 'abcdefgh');
    await store.removeItem('k');
    expect(await store.getItem('k')).toBeNull();
    expect(backend.data.size).toBe(0);
  });

  it('runs operations in order and keeps going after a failure', async () => {
    const backend = memoryBackend();
    let fail = true;
    const flaky: SecureBackend = {
      ...backend,
      setItemAsync: async (key, value) => {
        if (fail) {
          fail = false;
          throw new Error('locked');
        }
        await backend.setItemAsync(key, value);
      },
    };
    const store = createChunkedStore(flaky, 4);
    const first = store.setItem('k', 'one');
    const second = store.setItem('k', 'two');
    const read = store.getItem('k');
    await expect(first).rejects.toThrow('locked');
    await second;
    expect(await read).toBe('two');
  });
});
