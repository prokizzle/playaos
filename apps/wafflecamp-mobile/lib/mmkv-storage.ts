import { Platform } from 'react-native';
import { logger } from '@/lib/logger';

type SyncStorage = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
};

interface MMKVInstance {
  getString: (key: string) => string | undefined;
  set: (key: string, value: string) => void;
  remove: (key: string) => boolean;
}

type MMKVFactory = (options?: { id?: string }) => MMKVInstance;
type MMKVModuleLoader = () => unknown;

let nativeStorage: SyncStorage | null = null;
const persistentStorageInstances = new WeakSet<SyncStorage>();

function markPersistent(storage: SyncStorage): SyncStorage {
  persistentStorageInstances.add(storage);
  return storage;
}

/** True when writes survive process restart (MMKV or web localStorage). */
export function isSyncStoragePersistent(storage: SyncStorage): boolean {
  return persistentStorageInstances.has(storage);
}

function createWebStorage(): SyncStorage {
  const storage: SyncStorage = {
    getItem: (key) => {
      if (typeof window === 'undefined' || !window.localStorage) {
        return null;
      }
      return window.localStorage.getItem(key);
    },
    setItem: (key, value) => {
      if (typeof window === 'undefined' || !window.localStorage) {
        return;
      }
      window.localStorage.setItem(key, value);
    },
    removeItem: (key) => {
      if (typeof window === 'undefined' || !window.localStorage) {
        return;
      }
      window.localStorage.removeItem(key);
    },
  };

  if (typeof window !== 'undefined' && window.localStorage) {
    return markPersistent(storage);
  }
  return storage;
}

function createInMemoryStorage(): SyncStorage {
  const memory = new Map<string, string>();
  return {
    getItem: (key) => memory.get(key) ?? null,
    setItem: (key, value) => {
      memory.set(key, value);
    },
    removeItem: (key) => {
      memory.delete(key);
    },
  };
}

function resolveMMKVFactory(mmkvModule: unknown): MMKVFactory | null {
  if (!mmkvModule || typeof mmkvModule !== 'object' || !('createMMKV' in mmkvModule)) {
    return null;
  }

  const createMMKV = mmkvModule.createMMKV;
  return typeof createMMKV === 'function' ? (createMMKV as MMKVFactory) : null;
}

function loadMMKVModule(): unknown {
  // Dynamic require prevents test/web runtime failures.
  return require('react-native-mmkv');
}

function createNativeStorage(loadModule: MMKVModuleLoader = loadMMKVModule): SyncStorage {
  if (nativeStorage) {
    return nativeStorage;
  }

  try {
    const createMMKV = resolveMMKVFactory(loadModule());
    if (!createMMKV) {
      logger.warn('MMKV factory is unavailable; using in-memory storage fallback', {
        context: 'mmkv-storage-init-fallback',
      });
      nativeStorage = createInMemoryStorage();
      return nativeStorage;
    }

    const mmkv = createMMKV({ id: 'wafflecamp-mobile' });
    nativeStorage = markPersistent({
      getItem: (key) => mmkv.getString(key) ?? null,
      setItem: (key, value) => {
        mmkv.set(key, value);
      },
      removeItem: (key) => {
        mmkv.remove(key);
      },
    });
    return nativeStorage;
  } catch (error) {
    logger.warn('MMKV initialization failed; using in-memory storage fallback', {
      context: 'mmkv-storage-init-fallback',
      error: error instanceof Error ? error.message : String(error),
    });
    nativeStorage = createInMemoryStorage();
    return nativeStorage;
  }
}

export function createSyncStorage(
  platformOS: typeof Platform.OS = Platform.OS,
  loadModule?: MMKVModuleLoader,
): SyncStorage {
  return platformOS === 'web' ? createWebStorage() : createNativeStorage(loadModule);
}

export const syncStorage: SyncStorage = createSyncStorage();
