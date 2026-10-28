vi.mock('@/lib/offline/mutation-context', () => ({ captureOfflineMutationOwner: () => ({ authUserId: 'user-1', apiBaseUrl: 'https://api.test', supabaseUrl: 'https://auth.test' }) }));
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { createWrapper, createTestQueryClient } from './test-utils';

/* ------------------------------------------------------------------ */
/*  Hoisted mocks                                                      */
/* ------------------------------------------------------------------ */

const {
  apiMock,
  showToastMock,
  loggerMock,
  enqueueOfflineMutationMock,
  getIsOnlineMock,
} = vi.hoisted(() => ({
  apiMock: {
    get: vi.fn(),
    post: vi.fn(),
    delete: vi.fn(),
  },
  showToastMock: vi.fn(),
  loggerMock: {
    captureException: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
  enqueueOfflineMutationMock: vi.fn(),
  getIsOnlineMock: vi.fn(),
}));

vi.mock('@/lib/api', () => ({ api: apiMock }));
vi.mock('@/lib/logger', () => ({ logger: loggerMock }));
vi.mock('@/lib/offline/mutation-queue', () => ({
  enqueueOfflineMutation: enqueueOfflineMutationMock,
}));
vi.mock('@/lib/offline/network', () => ({
  getIsOnline: getIsOnlineMock,
}));
vi.mock('@/lib/user-error', () => ({
  getUserErrorMessage: vi.fn((_err: any, _ctx: string, fallback: string) => fallback),
  ACTIVE_BIKE_RESERVATION_PATTERN: /already have an active bike reservation/i,
}));
vi.mock('@/stores/toast-store', () => ({
  useToastStore: Object.assign(
    (selector: any) => selector({ showToast: showToastMock }),
    { getState: () => ({ showToast: showToastMock }) },
  ),
}));
vi.mock('@/stores/auth-store', () => ({
  useAuthStore: vi.fn((selector: any) =>
    selector({ session: { user: { id: 'user-1' } } }),
  ),
}));

import {
  bikesQueryOptions,
  useBikes,
  useRequestBikeRental,
} from '@/hooks/use-bikes';

beforeEach(() => {
  vi.clearAllMocks();
  getIsOnlineMock.mockResolvedValue(true);
});

/* ================================================================== */
/*  bikesQueryOptions                                                   */
/* ================================================================== */

describe('bikesQueryOptions', () => {
  it('sets queryKey with userId', () => {
    const opts = bikesQueryOptions('user-1');
    expect(opts.queryKey).toEqual(['bikes', 'user-1']);
  });

  it('is disabled when userId is empty', () => {
    const opts = bikesQueryOptions('');
    expect(opts.enabled).toBe(false);
  });

  it('is enabled when userId is present', () => {
    const opts = bikesQueryOptions('user-1');
    expect(opts.enabled).toBe(true);
  });
});

/* ================================================================== */
/*  useBikes                                                            */
/* ================================================================== */

describe('useBikes (no session)', () => {
  it('disables query when userId is undefined', async () => {
    const authStoreMock = await import('@/stores/auth-store');
    vi.mocked(authStoreMock.useAuthStore).mockImplementationOnce((selector: any) =>
      selector({ session: null }),
    );

    const { result } = renderHook(() => useBikes(), { wrapper: createWrapper() });

    expect(result.current.isFetching).toBe(false);
    expect(apiMock.get).not.toHaveBeenCalled();
  });
});

describe('useBikes', () => {
  it('calls api.get for bikes data', async () => {
    const mockData = { rental: null, bikeTypes: [] };
    apiMock.get.mockResolvedValueOnce(mockData);

    const { result } = renderHook(() => useBikes(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });

    expect(apiMock.get).toHaveBeenCalledWith('/api/member/bikes');
    expect(result.current.data).toEqual(mockData);
  });
});

/* ================================================================== */
/*  useRequestBikeRental                                                */
/* ================================================================== */

describe('useRequestBikeRental', () => {
  it('calls api.post with bikeTypeId and invalidates cache', async () => {
    apiMock.post.mockResolvedValueOnce({ success: true, rentalId: 'rental-1' });

    const queryClient = createTestQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    const { QueryClientProvider } = await import('@tanstack/react-query');

    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client: queryClient }, children);

    const { result } = renderHook(() => useRequestBikeRental(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync('bike-type-1');
    });

    expect(apiMock.post).toHaveBeenCalledWith('/api/member/bikes', {
      bikeTypeId: 'bike-type-1',
    }, { expectedAuthUserId: 'user-1' });
    expect(showToastMock).toHaveBeenCalledWith('success', 'Bike rental requested!');
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['bikes'] });
  });

  it('shows error toast on failure', async () => {
    const err = new Error('Request failed');
    apiMock.post.mockRejectedValueOnce(err);

    const queryClient = createTestQueryClient();
    const { QueryClientProvider } = await import('@tanstack/react-query');
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client: queryClient }, children);

    const { result } = renderHook(() => useRequestBikeRental(), { wrapper });

    await act(async () => {
      try {
        await result.current.mutateAsync('bike-type-1');
      } catch (_) {
        // expected
      }
    });

    expect(showToastMock).toHaveBeenCalledWith('error', 'Failed to request bike rental.');
  });

  it('queues bike request while offline', async () => {
    getIsOnlineMock.mockResolvedValueOnce(false);
    const queryClient = createTestQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    const { QueryClientProvider } = await import('@tanstack/react-query');
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client: queryClient }, children);

    const { result } = renderHook(() => useRequestBikeRental(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync('bike-type-1');
    });

    expect(enqueueOfflineMutationMock).toHaveBeenCalledWith({
      kind: 'bike-rental-request-v1',
      payload: { bikeTypeId: 'bike-type-1' },
    }, { authUserId: 'user-1', apiBaseUrl: 'https://api.test', supabaseUrl: 'https://auth.test' });
    expect(apiMock.post).not.toHaveBeenCalled();
    expect(invalidateSpy).not.toHaveBeenCalled();
    expect(showToastMock).toHaveBeenCalledWith('info', 'Bike request saved and will sync when back online.');
  });

  it('shows error toast when rejection is not an Error instance', async () => {
    apiMock.post.mockRejectedValueOnce('string error');

    const { result } = renderHook(() => useRequestBikeRental(), { wrapper: createWrapper() });

    await act(async () => {
      try {
        await result.current.mutateAsync('bike-type-1');
      } catch (_) {
        // expected
      }
    });

    expect(showToastMock).toHaveBeenCalledWith('error', 'Failed to request bike rental.');
  });

  it('invalidates bikes cache when user already has an active reservation', async () => {
    const err = new Error('You already have an active bike reservation');
    apiMock.post.mockRejectedValueOnce(err);

    const queryClient = createTestQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    const { QueryClientProvider } = await import('@tanstack/react-query');
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client: queryClient }, children);

    const { result } = renderHook(() => useRequestBikeRental(), { wrapper });

    await act(async () => {
      try {
        await result.current.mutateAsync('bike-type-1');
      } catch (_) {
        // expected
      }
    });

    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['bikes'] });
    expect(showToastMock).toHaveBeenCalledWith('error', 'Failed to request bike rental.');
  });
});
