import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/logger', () => ({ logger: { warn: vi.fn(), captureException: vi.fn() } }));

function installLocalStorageMock(): Storage {
  const store = new Map<string, string>();

  const localStorageMock: Storage = {
    get length() {
      return store.size;
    },
    clear: vi.fn(() => store.clear()),
    getItem: vi.fn((key: string) => store.get(key) ?? null),
    key: vi.fn((index: number) => Array.from(store.keys())[index] ?? null),
    removeItem: vi.fn((key: string) => {
      store.delete(key);
    }),
    setItem: vi.fn((key: string, value: string) => {
      store.set(key, value);
    }),
  };

  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: localStorageMock,
  });

  return localStorageMock;
}

describe('syncStorage', () => {
  afterEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.doUnmock('@/lib/logger');
  });

  it('uses localStorage on web', async () => {
    const localStorageMock = installLocalStorageMock();

    const { createSyncStorage, isSyncStoragePersistent } = await import('@/lib/mmkv-storage');
    const syncStorage = createSyncStorage('web');

    syncStorage.setItem('k', 'v');
    expect(syncStorage.getItem('k')).toBe('v');
    syncStorage.removeItem('k');

    expect(isSyncStoragePersistent(syncStorage)).toBe(true);

    expect(localStorageMock.setItem).toHaveBeenCalledWith('k', 'v');
    expect(localStorageMock.getItem).toHaveBeenCalledWith('k');
    expect(localStorageMock.removeItem).toHaveBeenCalledWith('k');
  });

  it('falls back to in-memory storage when MMKV throws', async () => {
    const warn = vi.fn();
    vi.doMock('@/lib/logger', () => ({
      logger: { warn },
    }));

    const { createSyncStorage, isSyncStoragePersistent } = await import('@/lib/mmkv-storage');
    const syncStorage = createSyncStorage('android', () => {
      throw new Error('module missing');
    });

    syncStorage.setItem('k', 'v');
    expect(syncStorage.getItem('k')).toBe('v');
    syncStorage.removeItem('k');
    expect(syncStorage.getItem('k')).toBeNull();
    expect(isSyncStoragePersistent(syncStorage)).toBe(false);
    expect(warn).toHaveBeenCalledWith(
      'MMKV initialization failed; using in-memory storage fallback',
      expect.objectContaining({ context: 'mmkv-storage-init-fallback' }),
    );
    expect(createSyncStorage('android')).toBe(syncStorage);
  });

  it('falls back to in-memory storage when the MMKV factory is unavailable', async () => {
    const warn = vi.fn();
    vi.doMock('@/lib/logger', () => ({
      logger: { warn },
    }));

    const { createSyncStorage, isSyncStoragePersistent } = await import('@/lib/mmkv-storage');
    const syncStorage = createSyncStorage('ios', () => ({ createMMKV: undefined }));

    syncStorage.setItem('k', 'v');
    expect(syncStorage.getItem('k')).toBe('v');
    expect(isSyncStoragePersistent(syncStorage)).toBe(false);
    expect(createSyncStorage('ios')).toBe(syncStorage);
    expect(warn).toHaveBeenCalledWith(
      'MMKV factory is unavailable; using in-memory storage fallback',
      expect.objectContaining({ context: 'mmkv-storage-init-fallback' }),
    );
  });

  it('uses MMKV storage on native when available', async () => {
    const store = new Map<string, string>();
    let createCount = 0;
    const createMMKV = () => {
      createCount += 1;
      return {
        getString(key: string) {
          return store.get(key);
        },

        set(key: string, value: string) {
          store.set(key, value);
        },

        remove(key: string) {
          return store.delete(key);
        },
      };
    };

    vi.doMock('@/lib/logger', () => ({
      logger: { warn: vi.fn() },
    }));

    const { createSyncStorage, isSyncStoragePersistent } = await import('@/lib/mmkv-storage');
    const syncStorage = createSyncStorage('ios', () => ({ createMMKV }));

    syncStorage.setItem('k', 'v');
    expect(syncStorage.getItem('k')).toBe('v');
    syncStorage.removeItem('k');
    expect(syncStorage.getItem('k')).toBeNull();
    expect(isSyncStoragePersistent(syncStorage)).toBe(true);

    expect(createSyncStorage('ios')).toBe(syncStorage);
    expect(createCount).toBe(1);
  });
});
