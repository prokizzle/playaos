import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { createWrapper } from './test-utils';

const { apiMock } = vi.hoisted(() => ({
  apiMock: { get: vi.fn(), post: vi.fn() },
}));

vi.mock('@/lib/api', () => ({ api: apiMock }));
vi.mock('@/stores/auth-store', () => ({
  useAuthStore: vi.fn((selector: any) =>
    selector({ session: { user: { id: 'user-1' } } }),
  ),
}));

import { paymentsQueryOptions, usePayments } from '@/hooks/use-payments';

const callCtx = {
  queryKey: [] as any,
  signal: new AbortController().signal,
  meta: undefined,
} as any;

beforeEach(() => {
  vi.clearAllMocks();
});

/* ================================================================== */
/*  paymentsQueryOptions                                               */
/* ================================================================== */

describe('paymentsQueryOptions', () => {
  it('sets queryKey with userId', () => {
    const opts = paymentsQueryOptions('user-1');
    expect(opts.queryKey).toEqual(['payments', 'user-1']);
  });

  it('is disabled when userId is empty', () => {
    const opts = paymentsQueryOptions('');
    expect(opts.enabled).toBe(false);
  });

  it('is enabled when userId is present', () => {
    const opts = paymentsQueryOptions('user-1');
    expect(opts.enabled).toBe(true);
  });

  it('calls GET /api/member/payments and returns the response', async () => {
    const mockResponse = {
      status: { paymentStatus: 'paid', amountOwed: 500, amountPaid: 500, remaining: 0 },
      history: [
        {
          id: 'p1',
          amount: 500,
          method: 'card',
          status: 'completed',
          transactionId: 'tx1',
          paymentDate: '2026-01-15',
          createdAt: '2026-01-15T00:00:00Z',
        },
      ],
      paymentUrl: 'https://givebutter.com/wafflecamp',
    };
    apiMock.get.mockResolvedValueOnce(mockResponse);

    const opts = paymentsQueryOptions('user-1');
    const result = await opts.queryFn!(callCtx);

    expect(apiMock.get).toHaveBeenCalledWith('/api/member/payments');
    expect(result).toEqual(mockResponse);
  });

  it('propagates errors from the API', async () => {
    apiMock.get.mockRejectedValueOnce(new Error('Network error'));

    const opts = paymentsQueryOptions('user-1');
    await expect(opts.queryFn!(callCtx)).rejects.toThrow('Network error');
  });
});

/* ================================================================== */
/*  usePayments                                                        */
/* ================================================================== */

describe('usePayments', () => {
  it('fetches payments and returns data', async () => {
    const mockData = { status: undefined, history: [], paymentUrl: undefined };
    apiMock.get.mockResolvedValueOnce(mockData);

    const { result } = renderHook(() => usePayments(), { wrapper: createWrapper() });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(apiMock.get).toHaveBeenCalledWith('/api/member/payments');
    expect(result.current.data).toEqual(mockData);
  });
});
