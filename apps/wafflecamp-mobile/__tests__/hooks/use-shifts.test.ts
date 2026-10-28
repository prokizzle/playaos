vi.mock('@/lib/offline/mutation-context', () => ({ captureOfflineMutationOwner: () => ({ authUserId: 'user-1', apiBaseUrl: 'https://api.test', supabaseUrl: 'https://auth.test' }) }));
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createWrapper } from './test-utils';

function createWrapperWithClient(queryClient: QueryClient) {
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return React.createElement(QueryClientProvider, { client: queryClient }, children);
  };
}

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
    post: vi.fn(),
    delete: vi.fn(),
    get: vi.fn(),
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
}));
vi.mock('@/stores/toast-store', () => ({
  useToastStore: {
    getState: () => ({ showToast: showToastMock }),
  },
}));
vi.mock('@/stores/auth-store', () => {
  const useAuthStore = vi.fn((selector: any) =>
    selector({ session: { user: { id: 'user-1' } } }),
  );
  (useAuthStore as any).getState = () => ({ session: { user: { id: 'user-1' } } });
  return { useAuthStore };
});
vi.mock('@/lib/supabase', () => ({
  apiBaseUrl: 'https://api.test',
  supabase: {
    from: vi.fn().mockReturnValue({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      gte: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue({ data: [], error: null }),
      then: (res: any) => Promise.resolve({ data: [], error: null }).then(res),
    }),
  },
}));
vi.mock('@/lib/queries/shifts', () => ({
  getAvailableShifts: vi.fn().mockResolvedValue({ data: [], error: null }),
  getMyShiftSignups: vi.fn().mockResolvedValue({ data: [], error: null }),
  getUserShiftIds: vi.fn().mockResolvedValue({ data: [], error: null }),
}));

import { useSignUpForShift, useCancelShift } from '@/hooks/use-shifts';

beforeEach(() => {
  vi.clearAllMocks();
  getIsOnlineMock.mockResolvedValue(true);
});

/* ================================================================== */
/*  useSignUpForShift                                                  */
/* ================================================================== */

describe('useSignUpForShift', () => {
  it('calls api.post on mutation', async () => {
    apiMock.post.mockResolvedValueOnce({ ok: true });

    const { result } = renderHook(() => useSignUpForShift(), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current.mutateAsync('shift-1');
    });

    expect(apiMock.post).toHaveBeenCalledWith('/api/member/shifts', { shiftId: 'shift-1' }, { expectedAuthUserId: 'user-1' });
  });

  it('shows toast and logs error on failure (onError path)', async () => {
    const err = new Error('Signup failed');
    apiMock.post.mockRejectedValueOnce(err);

    const { result } = renderHook(() => useSignUpForShift(), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      try {
        await result.current.mutateAsync('shift-1');
      } catch (_) {
        // expected
      }
    });

    await waitFor(() => {
      expect(loggerMock.captureException).toHaveBeenCalledWith(err, { context: 'shift-signup' });
    });
    expect(showToastMock).toHaveBeenCalledWith('error', 'Failed to sign up for shift.');
  });

  it('queues signup while offline', async () => {
    getIsOnlineMock.mockResolvedValueOnce(false);
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    const wrapper = createWrapperWithClient(queryClient);
    const { result } = renderHook(() => useSignUpForShift(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync('shift-1');
    });

    expect(enqueueOfflineMutationMock).toHaveBeenCalledWith({
      kind: 'shift-signup-v1',
      payload: { shiftId: 'shift-1' },
    }, { authUserId: 'user-1', apiBaseUrl: 'https://api.test', supabaseUrl: 'https://auth.test' });
    expect(apiMock.post).not.toHaveBeenCalled();
    expect(invalidateSpy).not.toHaveBeenCalled();
    expect(showToastMock).toHaveBeenCalledWith(
      'info',
      'Shift signup saved and will sync when back online.',
    );
  });
});

/* ================================================================== */
/*  useCancelShift                                                     */
/* ================================================================== */

describe('useCancelShift', () => {
  it('calls api.delete on mutation', async () => {
    apiMock.delete.mockResolvedValueOnce({ ok: true });

    const { result } = renderHook(() => useCancelShift(), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current.mutateAsync('signup-1');
    });

    expect(apiMock.delete).toHaveBeenCalledWith('/api/member/shifts?signupId=signup-1', undefined, { expectedAuthUserId: 'user-1' });
  });

  it('shows toast and logs error on failure (onError path)', async () => {
    const err = new Error('Cancel failed');
    apiMock.delete.mockRejectedValueOnce(err);

    const { result } = renderHook(() => useCancelShift(), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      try {
        await result.current.mutateAsync('signup-1');
      } catch (_) {
        // expected
      }
    });

    await waitFor(() => {
      expect(loggerMock.captureException).toHaveBeenCalledWith(err, { context: 'shift-cancel' });
    });
    expect(showToastMock).toHaveBeenCalledWith('error', 'Failed to cancel shift.');
  });

  it('queues cancel while offline', async () => {
    getIsOnlineMock.mockResolvedValueOnce(false);
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    const wrapper = createWrapperWithClient(queryClient);
    const { result } = renderHook(() => useCancelShift(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync('signup-1');
    });

    expect(enqueueOfflineMutationMock).toHaveBeenCalledWith({
      kind: 'shift-cancel-v1',
      payload: { signupId: 'signup-1' },
    }, { authUserId: 'user-1', apiBaseUrl: 'https://api.test', supabaseUrl: 'https://auth.test' });
    expect(apiMock.delete).not.toHaveBeenCalled();
    expect(invalidateSpy).not.toHaveBeenCalled();
    expect(showToastMock).toHaveBeenCalledWith(
      'info',
      'Shift cancellation saved and will sync when back online.',
    );
  });
});
