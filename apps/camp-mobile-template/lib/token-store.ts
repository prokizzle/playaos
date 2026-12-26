// Key-value storage for the session. expo-secure-store caps one value at 2048 bytes and access
// tokens can exceed that, so a value is split over `key`, `key.1`, `key.2`, ... and every
// operation runs one at a time so a read never sees half a write.

/** The subset of expo-secure-store this needs (also easy to fake in tests). */
export interface SecureBackend {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

export interface KeyValueStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export const CHUNK_SIZE = 1800;

export function createChunkedStore(backend: SecureBackend, chunkSize = CHUNK_SIZE): KeyValueStore {
  const chunkKey = (key: string, index: number) => (index === 0 ? key : `${key}.${index}`);

  async function clear(key: string): Promise<void> {
    for (let index = 0; ; index++) {
      const name = chunkKey(key, index);
      if ((await backend.getItemAsync(name)) === null) return;
      await backend.deleteItemAsync(name);
    }
  }

  async function read(key: string): Promise<string | null> {
    let value: string | null = null;
    for (let index = 0; ; index++) {
      const chunk = await backend.getItemAsync(chunkKey(key, index));
      if (chunk === null) return value;
      value = (value ?? '') + chunk;
    }
  }

  async function write(key: string, value: string): Promise<void> {
    // Clear first so a shorter value never inherits a stale tail chunk from a longer one.
    await clear(key);
    for (let index = 0; index * chunkSize < value.length || index === 0; index++) {
      await backend.setItemAsync(
        chunkKey(key, index),
        value.slice(index * chunkSize, (index + 1) * chunkSize),
      );
    }
  }

  let queue: Promise<unknown> = Promise.resolve();
  function serial<T>(operation: () => Promise<T>): Promise<T> {
    const result = queue.then(operation);
    queue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  return {
    getItem: (key) => serial(() => read(key)),
    setItem: (key, value) => serial(() => write(key, value)),
    removeItem: (key) => serial(() => clear(key)),
  };
}
