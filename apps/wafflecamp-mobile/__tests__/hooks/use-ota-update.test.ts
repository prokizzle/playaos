import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useOtaUpdate } from '@/hooks/use-ota-update';
import type { OtaUpdatesApi } from '@/lib/ota-update';

vi.mock('@/lib/supabase', () => ({
  supabase: {
    removeAllChannels: vi.fn().mockResolvedValue(undefined),
  },
}));

function createMockUpdates(overrides: Partial<OtaUpdatesApi> = {}): OtaUpdatesApi {
  return {
    checkForUpdateAsync: vi.fn().mockResolvedValue({ isAvailable: false }),
    fetchUpdateAsync: vi.fn(),
    reloadAsync: vi.fn(),
    ...overrides,
  };
}

describe('useOtaUpdate', () => {
  let originalDev: boolean;

  beforeEach(() => {
    vi.useRealTimers();
    originalDev = (globalThis as any).__DEV__;
  });

  afterEach(() => {
    (globalThis as any).__DEV__ = originalDev;
  });

  it('does nothing in dev mode', async () => {
    (globalThis as any).__DEV__ = true;

    const mockUpdates = createMockUpdates({
      checkForUpdateAsync: vi.fn(),
    });
    const addListener = vi.fn(() => ({ remove: vi.fn() }));

    const { result } = renderHook(() =>
      useOtaUpdate({ updates: mockUpdates, addAppStateListener: addListener }),
    );

    expect(result.current.updateReady).toBe(false);
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockUpdates.checkForUpdateAsync).not.toHaveBeenCalled();
    expect(addListener).not.toHaveBeenCalled();
  });

  it('checks for update on mount when not in dev mode', async () => {
    (globalThis as any).__DEV__ = false;

    const mockCheck = vi.fn().mockResolvedValue({ isAvailable: false });
    const mockUpdates = createMockUpdates({
      checkForUpdateAsync: mockCheck,
    });

    const { result } = renderHook(() => useOtaUpdate({ updates: mockUpdates }));

    await waitFor(() => {
      expect(mockCheck).toHaveBeenCalled();
    });

    expect(result.current.updateReady).toBe(false);
  });

  it('sets updateReady when update is available and new', async () => {
    (globalThis as any).__DEV__ = false;

    const mockUpdates = createMockUpdates({
      checkForUpdateAsync: vi.fn().mockResolvedValue({ isAvailable: true }),
      fetchUpdateAsync: vi.fn().mockResolvedValue({ isNew: true }),
    });

    const { result } = renderHook(() => useOtaUpdate({ updates: mockUpdates }));

    await waitFor(() => {
      expect(result.current.updateReady).toBe(true);
    });
  });

  it('does not set updateReady when fetched update is not new', async () => {
    (globalThis as any).__DEV__ = false;

    const mockFetch = vi.fn().mockResolvedValue({ isNew: false });
    const mockUpdates = createMockUpdates({
      checkForUpdateAsync: vi.fn().mockResolvedValue({ isAvailable: true }),
      fetchUpdateAsync: mockFetch,
    });

    const { result } = renderHook(() => useOtaUpdate({ updates: mockUpdates }));

    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalled();
    });

    expect(result.current.updateReady).toBe(false);
  });

  it('logs warning when update check fails', async () => {
    (globalThis as any).__DEV__ = false;

    const { logger } = await import('@/lib/logger');
    const mockWarn = vi.spyOn(logger, 'warn').mockImplementation(() => {});

    const mockUpdates = createMockUpdates({
      checkForUpdateAsync: vi.fn().mockRejectedValue(new Error('Network error')),
    });

    const { result } = renderHook(() => useOtaUpdate({ updates: mockUpdates }));

    await waitFor(() => {
      expect(mockWarn).toHaveBeenCalledWith('OTA update check failed', expect.any(Object));
    });

    expect(result.current.updateReady).toBe(false);
    mockWarn.mockRestore();
  });

  it('reloadApp calls Updates.reloadAsync', async () => {
    (globalThis as any).__DEV__ = true;

    const mockReload = vi.fn().mockResolvedValue(undefined);
    const mockUpdates = createMockUpdates({
      reloadAsync: mockReload,
    });

    const { result } = renderHook(() => useOtaUpdate({ updates: mockUpdates }));

    await act(async () => {
      await result.current.reloadApp();
    });

    expect(mockReload).toHaveBeenCalled();
  });

  it('checks for update when app returns to foreground', async () => {
    (globalThis as any).__DEV__ = false;

    let capturedCallback: ((state: string) => void) | null = null;
    const removeFn = vi.fn();

    const addMock = vi.fn((_listener: (state: string) => void) => {
      capturedCallback = _listener;
      return { remove: removeFn };
    });

    const mockCheck = vi.fn().mockResolvedValue({ isAvailable: false });
    const mockUpdates = createMockUpdates({
      checkForUpdateAsync: mockCheck,
    });

    renderHook(() => useOtaUpdate({ updates: mockUpdates, addAppStateListener: addMock }));

    await waitFor(() => {
      expect(mockCheck).toHaveBeenCalledTimes(1);
    });

    if (capturedCallback) {
      await act(async () => {
        capturedCallback!('active');
      });
    }

    await waitFor(() => {
      expect(mockCheck).toHaveBeenCalledTimes(2);
    });
  });

  it('cleans up AppState listener on unmount', async () => {
    (globalThis as any).__DEV__ = false;

    const removeFn = vi.fn();
    const addMock = vi.fn(() => ({ remove: removeFn }));

    const mockUpdates = createMockUpdates({
      checkForUpdateAsync: vi.fn().mockResolvedValue({ isAvailable: false }),
    });

    const { unmount } = renderHook(() =>
      useOtaUpdate({ updates: mockUpdates, addAppStateListener: addMock }),
    );

    unmount();

    expect(removeFn).toHaveBeenCalled();
  });

  it('does not check for update when AppState changes to non-active state', async () => {
    (globalThis as any).__DEV__ = false;

    let capturedCallback: ((state: string) => void) | null = null;
    const addMock = vi.fn((_listener: (state: string) => void) => {
      capturedCallback = _listener;
      return { remove: vi.fn() };
    });

    const mockCheck = vi.fn().mockResolvedValue({ isAvailable: false });
    const mockUpdates = createMockUpdates({
      checkForUpdateAsync: mockCheck,
    });

    renderHook(() => useOtaUpdate({ updates: mockUpdates, addAppStateListener: addMock }));

    await waitFor(() => {
      expect(mockCheck).toHaveBeenCalledTimes(1);
    });

    if (capturedCallback) {
      await act(async () => {
        capturedCallback!('background');
      });
    }

    expect(mockCheck).toHaveBeenCalledTimes(1);
  });
});
