import React from 'react';
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { renderHook, waitFor, act } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  flushOfflineMutationsMock,
  getQueuedOfflineMutationsMock,
  clearOfflineMutationsMock,
  showToastMock,
  fetchMock,
  addEventListenerMock,
  subscribeOfflineMutationQueueMock,
} = vi.hoisted(() => ({
  flushOfflineMutationsMock: vi.fn(),
  getQueuedOfflineMutationsMock: vi.fn(),
  clearOfflineMutationsMock: vi.fn(),
  showToastMock: vi.fn(),
  fetchMock: vi.fn(),
  addEventListenerMock: vi.fn(),
  subscribeOfflineMutationQueueMock: vi.fn(),
}));

vi.mock('@/lib/offline/mutation-queue', () => ({
  flushOfflineMutations: flushOfflineMutationsMock,
  getQueuedOfflineMutations: getQueuedOfflineMutationsMock,
  clearOfflineMutations: clearOfflineMutationsMock,
  subscribeOfflineMutationQueue: subscribeOfflineMutationQueueMock,
}));

const captureExceptionMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/logger', () => ({ logger: { captureException: captureExceptionMock } }));

vi.mock('@/stores/toast-store', () => ({
  useToastStore: (selector: (state: { showToast: typeof showToastMock }) => unknown) =>
    selector({ showToast: showToastMock }),
}));

vi.mock('@react-native-community/netinfo', () => ({
  default: {
    fetch: fetchMock,
    addEventListener: addEventListenerMock,
  },
}));

import { useOfflineSync } from '@/hooks/use-offline-sync';

function createWrapper(queryClient: QueryClient) {
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return React.createElement(QueryClientProvider, { client: queryClient }, children);
  };
}

describe('useOfflineSync', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock.mockResolvedValue({ isConnected: true, isInternetReachable: true });
    addEventListenerMock.mockImplementation(() => () => {});
    subscribeOfflineMutationQueueMock.mockImplementation(() => () => {});
    getQueuedOfflineMutationsMock.mockReturnValue([]);
    flushOfflineMutationsMock.mockResolvedValue(0);
  });

  it('sets online manager state from NetInfo', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const setOnlineSpy = vi.spyOn(onlineManager, 'setOnline');

    renderHook(() => useOfflineSync('user-1'), { wrapper: createWrapper(queryClient) });

    await waitFor(() => {
      expect(setOnlineSpy).toHaveBeenCalledWith(true);
    });
  });

  it('flushes queued mutations and invalidates related queries when pending changes exist', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    getQueuedOfflineMutationsMock.mockReturnValue([{ id: 'queued' }]);
    flushOfflineMutationsMock.mockResolvedValueOnce(1);

    renderHook(() => useOfflineSync('user-1'), { wrapper: createWrapper(queryClient) });

    await waitFor(() => {
      expect(flushOfflineMutationsMock).toHaveBeenCalledTimes(1);
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['shifts'] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['bikes'] });
      expect(showToastMock).toHaveBeenCalledWith('success', 'Saved offline changes after reconnecting.');
    });
  });

  it('does not flush when no authenticated user is present', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    getQueuedOfflineMutationsMock.mockReturnValue([{ id: 'queued' }]);

    const { result } = renderHook(() => useOfflineSync(undefined), {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() => {
      expect(result.current.queuedCount).toBe(0);
    });
    expect(flushOfflineMutationsMock).not.toHaveBeenCalled();
  });

  it('does not flush while offline', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    fetchMock.mockResolvedValueOnce({ isConnected: false, isInternetReachable: false });
    getQueuedOfflineMutationsMock.mockReturnValue([{ id: 'queued' }]);

    renderHook(() => useOfflineSync('user-1'), { wrapper: createWrapper(queryClient) });

    await waitFor(() => {
      expect(flushOfflineMutationsMock).not.toHaveBeenCalled();
    });
  });

  it('clears queue when user logs out after being authenticated', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });

    const { rerender } = renderHook(
      ({ userId }: { userId: string | undefined }) => useOfflineSync(userId),
      {
        initialProps: { userId: 'user-1' as string | undefined },
        wrapper: createWrapper(queryClient),
      },
    );

    rerender({ userId: undefined });

    await waitFor(() => {
      expect(clearOfflineMutationsMock).toHaveBeenCalledTimes(1);
    });
  });
  it('does not invalidate a new session or show an old success after sign-out during replay', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    getQueuedOfflineMutationsMock.mockReturnValue([{ id: 'queued' }]);
    let resolve: (count: number) => void = () => {};
    flushOfflineMutationsMock.mockReturnValueOnce(new Promise<number>((res) => { resolve = res; }));
    const { rerender } = renderHook(({ userId }) => useOfflineSync(userId), {
      initialProps: { userId: 'old-user' as string | undefined }, wrapper: createWrapper(queryClient),
    });
    await waitFor(() => expect(flushOfflineMutationsMock).toHaveBeenCalledTimes(1));
    rerender({ userId: undefined });
    await act(async () => { resolve(1); });
    expect(clearOfflineMutationsMock).toHaveBeenCalled();
    expect(invalidateSpy).not.toHaveBeenCalled();
    expect(showToastMock).not.toHaveBeenCalled();
  });

  it('does not show a success if the session changes during query invalidation', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    let resolve: () => void = () => {};
    vi.spyOn(queryClient, 'invalidateQueries').mockReturnValue(new Promise<void>((res) => { resolve = res; }));
    getQueuedOfflineMutationsMock.mockReturnValue([{ id: 'queued' }]);
    flushOfflineMutationsMock.mockResolvedValueOnce(1);
    const { rerender } = renderHook(({ userId }) => useOfflineSync(userId), {
      initialProps: { userId: 'old-user' as string | undefined }, wrapper: createWrapper(queryClient),
    });
    await waitFor(() => expect(queryClient.invalidateQueries).toHaveBeenCalled());
    rerender({ userId: undefined });
    await act(async () => { resolve(); });
    expect(showToastMock).not.toHaveBeenCalled();
  });

  it('handles setup replay failures without an unhandled promise rejection', async () => {
    const queryClient = new QueryClient();
    getQueuedOfflineMutationsMock.mockReturnValue([{ id: 'queued' }]);
    flushOfflineMutationsMock.mockRejectedValueOnce(new Error('storage unavailable'));
    const { result } = renderHook(() => useOfflineSync('user'), { wrapper: createWrapper(queryClient) });
    await waitFor(() => expect(captureExceptionMock).toHaveBeenCalledWith(
      expect.any(Error), { context: 'offline-sync-setup' },
    ));
    expect(result.current.isFlushing).toBe(false);
    expect(showToastMock).not.toHaveBeenCalled();
  });

  it('handles reconnect replay failures without an unhandled rejection', async () => {
    const queryClient = new QueryClient();
    renderHook(() => useOfflineSync('user'), { wrapper: createWrapper(queryClient) });
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    getQueuedOfflineMutationsMock.mockReturnValue([{ id: 'queued' }]);
    flushOfflineMutationsMock.mockRejectedValueOnce(new Error('storage unavailable'));
    const callback = addEventListenerMock.mock.calls[0][0];
    await act(async () => { callback({ isConnected: true, isInternetReachable: true }); });
    await waitFor(() => expect(captureExceptionMock).toHaveBeenCalledWith(
      expect.any(Error), { context: 'offline-sync-reconnect' },
    ));
  });

});
