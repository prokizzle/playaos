import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { createWrapper } from './test-utils';

/* ------------------------------------------------------------------ */
/*  Hoisted mocks                                                      */
/* ------------------------------------------------------------------ */

const { apiMock, showToastMock, loggerMock } = vi.hoisted(() => ({
  apiMock: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
  },
  showToastMock: vi.fn(),
  loggerMock: {
    captureException: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

vi.mock('@/lib/api', () => ({ api: apiMock }));
vi.mock('@/lib/logger', () => ({ logger: loggerMock }));
vi.mock('@/lib/user-error', () => ({
  getUserErrorMessage: vi.fn((_err: any, _ctx: string, fallback: string) => fallback),
}));
vi.mock('@/stores/toast-store', () => ({
  useToastStore: {
    getState: () => ({ showToast: showToastMock }),
  },
}));
vi.mock('@/stores/auth-store', () => ({
  useAuthStore: vi.fn((selector: any) =>
    selector({ session: { user: { id: 'user-1' } } }),
  ),
}));

import {
  applicationQueryOptions,
  useApplication,
  useSaveDraft,
  useSubmitApplication,
} from '@/hooks/use-application';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('applicationQueryOptions', () => {
  it('has correct query key', () => {
    expect(applicationQueryOptions('user-1').queryKey).toEqual(['application', 'user-1']);
  });

  it('is disabled when userId is empty', () => {
    expect(applicationQueryOptions('').enabled).toBe(false);
  });

  it('queryFn calls the application API', async () => {
    const mockData = { id: '1', status: 'draft', year: 2026 };
    apiMock.get.mockResolvedValueOnce(mockData);

    const opts = applicationQueryOptions('user-1');
    const result = await opts.queryFn!({ queryKey: ['application', 'user-1'], signal: new AbortController().signal, meta: undefined } as any);
    expect(apiMock.get).toHaveBeenCalledWith('/api/member/application');
    expect(result).toEqual(mockData);
  });
});

describe('useApplication', () => {
  it('queries with the session user id', async () => {
    const { useAuthStore } = await import('@/stores/auth-store');
    vi.mocked(useAuthStore).mockImplementation((selector: any) =>
      selector({ session: { user: { id: 'user-1' } } }),
    );

    apiMock.get.mockResolvedValueOnce({ hasApplication: false, application: null, profile: {} });

    const { result } = renderHook(() => useApplication(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(apiMock.get).toHaveBeenCalledWith('/api/member/application');
  });

  it('does not run when there is no session user id', async () => {
    const { useAuthStore } = await import('@/stores/auth-store');
    vi.mocked(useAuthStore).mockImplementation((selector: any) => selector({ session: null }));

    const { result } = renderHook(() => useApplication(), {
      wrapper: createWrapper(),
    });

    expect(result.current.fetchStatus).toBe('idle');
    expect(apiMock.get).not.toHaveBeenCalled();
  });
});

/* ================================================================== */
/*  useSaveDraft – onError path (lines 46-54)                          */
/* ================================================================== */

describe('useSaveDraft', () => {
  it('calls api.patch on mutation', async () => {
    apiMock.patch.mockResolvedValueOnce({ ok: true });

    const { result } = renderHook(() => useSaveDraft(), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current.mutateAsync({ draft: { step: 1, answers: {} } as any });
    });

    expect(apiMock.patch).toHaveBeenCalledWith(
      '/api/member/application',
      expect.any(Object),
      expect.any(Object),
    );
  });

  it('rejects on failure and does not show a toast (callers own error handling)', async () => {
    const err = new Error('Save failed');
    apiMock.patch.mockRejectedValueOnce(err);

    const { result } = renderHook(() => useSaveDraft(), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      try {
        await result.current.mutateAsync({ draft: { step: 1 } as any });
      } catch (_) {
        // expected
      }
    });

    expect(showToastMock).not.toHaveBeenCalled();
    expect(loggerMock.captureException).not.toHaveBeenCalled();
  });
});

/* ================================================================== */
/*  useSubmitApplication – onError path (lines 65-73)                  */
/* ================================================================== */

describe('useSubmitApplication', () => {
  it('calls api.post on mutation', async () => {
    apiMock.post.mockResolvedValueOnce({ ok: true });

    const { result } = renderHook(() => useSubmitApplication(), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current.mutateAsync({ answers: {} } as any);
    });

    expect(apiMock.post).toHaveBeenCalledWith('/api/member/application', expect.any(Object));
  });

  it('shows toast and logs error on failure', async () => {
    const err = new Error('Submit failed');
    apiMock.post.mockRejectedValueOnce(err);

    const { result } = renderHook(() => useSubmitApplication(), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      try {
        await result.current.mutateAsync({ answers: {} } as any);
      } catch (_) {
        // expected
      }
    });

    await waitFor(() => {
      expect(loggerMock.captureException).toHaveBeenCalledWith(err, { context: 'application-submit' });
    });
    expect(showToastMock).toHaveBeenCalledWith('error', 'Failed to submit application.');
  });
});
