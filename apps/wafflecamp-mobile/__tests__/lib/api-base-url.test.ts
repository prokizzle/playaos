import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-native-url-polyfill/auto', () => ({}));

describe('resolveApiBaseUrl', () => {
  afterEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it('uses configured Next API base URL on iOS', async () => {
    vi.doMock('react-native-web', () => ({
      Platform: { OS: 'ios' },
      NativeModules: {},
    }));
    vi.doMock('@/lib/logger', () => ({
      logger: { error: vi.fn(), warn: vi.fn() },
    }));

    const { resolveApiBaseUrl } = await import('@/lib/api-base-url');

    expect(resolveApiBaseUrl('http://localhost:3000')).toBe('http://localhost:3000');
  });

  it('remaps localhost for Android emulator', async () => {
    vi.doMock('react-native-web', () => ({
      Platform: { OS: 'android' },
      NativeModules: {},
    }));
    vi.doMock('@/lib/logger', () => ({
      logger: { error: vi.fn(), warn: vi.fn() },
    }));

    const { resolveApiBaseUrl } = await import('@/lib/api-base-url');

    expect(resolveApiBaseUrl('http://localhost:3000')).toBe('http://10.0.2.2:3000');
  });

  it('falls back from local Supabase Functions to local Next API server', async () => {
    const warn = vi.fn();
    vi.doMock('react-native-web', () => ({
      Platform: { OS: 'ios' },
      NativeModules: {},
    }));
    vi.doMock('@/lib/logger', () => ({
      logger: { error: vi.fn(), warn },
    }));

    const { resolveApiBaseUrl } = await import('@/lib/api-base-url');

    expect(resolveApiBaseUrl('http://127.0.0.1:54321/functions/v1')).toBe(
      'http://localhost:3000',
    );
    expect(warn).toHaveBeenCalledWith(
      'Ignoring local Supabase Functions API base for Next API routes',
      expect.objectContaining({
        context: 'api-base-url-fallback',
        configuredApiBaseUrl: 'http://127.0.0.1:54321/functions/v1',
        resolvedApiBaseUrl: 'http://localhost:3000',
      }),
    );
  });

  it('falls back to local Next API server when unset', async () => {
    vi.doMock('react-native-web', () => ({
      Platform: { OS: 'ios' },
      NativeModules: {},
    }));
    vi.doMock('@/lib/logger', () => ({
      logger: { error: vi.fn(), warn: vi.fn() },
    }));

    const { resolveApiBaseUrl } = await import('@/lib/api-base-url');

    expect(resolveApiBaseUrl(undefined)).toBe('http://localhost:3000');
  });

  it('throws when API base URL is unset outside development', async () => {
    const error = vi.fn();
    vi.stubGlobal('__DEV__', false);
    vi.doMock('react-native-web', () => ({
      Platform: { OS: 'ios' },
      NativeModules: {},
    }));
    vi.doMock('@/lib/logger', () => ({
      logger: { error, warn: vi.fn() },
    }));

    const { resolveApiBaseUrl } = await import('@/lib/api-base-url');

    expect(() => resolveApiBaseUrl('')).toThrow(
      'EXPO_PUBLIC_API_BASE_URL is required in non-development builds',
    );
    expect(error).toHaveBeenCalledWith(
      'EXPO_PUBLIC_API_BASE_URL is required in non-development builds',
      { context: 'api-base-url-missing' },
    );
  });

  it('keeps malformed URLs unchanged', async () => {
    vi.doMock('react-native-web', () => ({
      Platform: { OS: 'ios' },
      NativeModules: {},
    }));
    vi.doMock('@/lib/logger', () => ({
      logger: { error: vi.fn(), warn: vi.fn() },
    }));

    const { resolveApiBaseUrl } = await import('@/lib/api-base-url');

    expect(resolveApiBaseUrl('not a url')).toBe('not a url');
  });
});
