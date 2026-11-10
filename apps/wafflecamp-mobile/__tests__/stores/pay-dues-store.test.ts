import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockPost = vi.fn();
vi.mock('@/lib/api', () => ({ api: { post: (...args: unknown[]) => mockPost(...args) } }));

const mockShowToast = vi.fn();
vi.mock('@/stores/toast-store', () => ({
  useToastStore: { getState: () => ({ showToast: mockShowToast }) },
}));

vi.mock('@/lib/logger', () => ({
  logger: { warn: vi.fn(), captureException: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { renderHook } from '@testing-library/react';
import { usePayDuesStore, usePayDuesTier } from '@/stores/pay-dues-store';
import { logger } from '@/lib/logger';

describe('usePayDuesStore', () => {
  beforeEach(() => {
    usePayDuesStore.setState({
      selectedTier: null,
      minTier: null,
      userId: null,
      isPending: false,
      latestRequestId: 0,
    });
    vi.clearAllMocks();
    // Default: successful save
    mockPost.mockResolvedValue({ error: null });
  });

  describe('simple setters', () => {
    it('setInitialTier sets selectedTier', () => {
      usePayDuesStore.getState().setInitialTier('base');
      expect(usePayDuesStore.getState().selectedTier).toBe('base');
    });

    it('setMinTier sets minTier', () => {
      usePayDuesStore.getState().setMinTier('supporter');
      expect(usePayDuesStore.getState().minTier).toBe('supporter');
    });

    it('setUserId sets userId', () => {
      usePayDuesStore.getState().setUserId('user-1');
      expect(usePayDuesStore.getState().userId).toBe('user-1');
    });
  });

  describe('minTier enforcement', () => {
    beforeEach(() => {
      usePayDuesStore.setState({ userId: 'test-user' });
    });

    it('allows selecting a tier at or above minTier', () => {
      usePayDuesStore.getState().setMinTier('supporter');
      usePayDuesStore.getState().changeTier('supporter');
      expect(usePayDuesStore.getState().selectedTier).toBe('supporter');
    });

    it('allows selecting a tier above minTier', () => {
      usePayDuesStore.getState().setMinTier('supporter');
      usePayDuesStore.getState().changeTier('patron');
      expect(usePayDuesStore.getState().selectedTier).toBe('patron');
    });

    it('blocks selecting a tier below minTier and shows toast', () => {
      usePayDuesStore.getState().setMinTier('supporter');
      usePayDuesStore.getState().changeTier('base');
      expect(usePayDuesStore.getState().selectedTier).toBeNull();
      expect(mockShowToast).toHaveBeenCalledWith(
        'error',
        'Minimum tier is supporter for your transport mode.',
      );
    });

    it('allows any tier when minTier is null', () => {
      usePayDuesStore.getState().changeTier('base');
      expect(usePayDuesStore.getState().selectedTier).toBe('base');
    });
  });

  describe('changeTier without userId', () => {
    it('warns and does not persist when userId is null', () => {
      usePayDuesStore.setState({ userId: null });
      usePayDuesStore.getState().changeTier('base');
      expect(logger.warn).toHaveBeenCalledWith(
        'changeTier called without userId — tier will not persist',
      );
      expect(mockPost).not.toHaveBeenCalled();
    });
  });

  describe('changeTier persistence', () => {
    beforeEach(() => {
      usePayDuesStore.setState({ userId: 'user-1' });
    });

    it('sets isPending during save and clears after', async () => {
      let resolveEq!: (value: any) => void;
      mockPost.mockReturnValueOnce(
        new Promise((r) => {
          resolveEq = r;
        }),
      );

      usePayDuesStore.getState().changeTier('standard');
      expect(usePayDuesStore.getState().isPending).toBe(true);
      expect(usePayDuesStore.getState().selectedTier).toBe('standard');

      resolveEq({ error: null });
      await vi.waitFor(() => {
        expect(usePayDuesStore.getState().isPending).toBe(false);
      });
    });

    it('increments latestRequestId on each change', () => {
      usePayDuesStore.getState().changeTier('base');
      expect(usePayDuesStore.getState().latestRequestId).toBe(1);
      usePayDuesStore.getState().changeTier('standard');
      expect(usePayDuesStore.getState().latestRequestId).toBe(2);
    });

    it('uses the authenticated dues tier contract', () => {
      usePayDuesStore.getState().changeTier('patron');
      // No auth session in this suite, so the request carries no account binding.
      expect(mockPost).toHaveBeenCalledWith(
        '/api/member/dues',
        { tier: 'patron', expectedUserId: 'user-1' },
        {},
      );
    });

    it('rolls back optimistic update on error', async () => {
      usePayDuesStore.setState({ selectedTier: 'base' });
      mockPost.mockRejectedValueOnce(new Error('DB error'));

      usePayDuesStore.getState().changeTier('patron');
      // Optimistic update happened
      expect(usePayDuesStore.getState().selectedTier).toBe('patron');

      await vi.waitFor(() => {
        expect(usePayDuesStore.getState().isPending).toBe(false);
      });
      // Rolled back
      expect(usePayDuesStore.getState().selectedTier).toBe('base');
      expect(mockShowToast).toHaveBeenCalledWith(
        'error',
        'Failed to save tier selection. Please try again.',
      );
    });

    it('does not roll back if a newer request has been made', async () => {
      // First request will error but slowly
      let rejectFirst!: (value: any) => void;
      mockPost.mockReturnValueOnce(
        new Promise((_r, reject) => {
          rejectFirst = reject;
        }),
      );

      usePayDuesStore.setState({ selectedTier: 'base' });
      usePayDuesStore.getState().changeTier('standard');

      // Second request immediately succeeds
      mockPost.mockResolvedValueOnce({ error: null });
      usePayDuesStore.getState().changeTier('patron');

      // Resolve first request with error — should NOT roll back because latestRequestId moved on
      rejectFirst(new Error('DB error'));
      await vi.waitFor(() => {
        expect(usePayDuesStore.getState().isPending).toBe(false);
      });
      // Should remain patron from the second request
      expect(usePayDuesStore.getState().selectedTier).toBe('patron');
    });
  });

  it('ignores delayed tier failures after account change', async () => {
    let reject: (error: Error) => void = () => {};
    let settled = false;
    const request = new Promise((_resolve, rej) => {
      reject = rej;
    });
    void request.catch(() => {
      settled = true;
    });
    mockPost.mockReturnValueOnce(request);
    usePayDuesStore.setState({
      userId: 'old',
      selectedTier: 'base',
      latestRequestId: 0,
      isPending: false,
    });
    mockShowToast.mockClear();
    usePayDuesStore.getState().changeTier('patron');
    usePayDuesStore.getState().setUserId('new');
    expect(usePayDuesStore.getState()).toMatchObject({
      userId: 'new',
      selectedTier: null,
      isPending: false,
    });
    reject(new Error('old request'));
    await vi.waitFor(() => expect(settled).toBe(true));
    await vi.waitFor(() => expect(usePayDuesStore.getState().isPending).toBe(false));
    expect(mockShowToast).not.toHaveBeenCalled();
    expect(usePayDuesStore.getState()).toMatchObject({
      userId: 'new',
      selectedTier: null,
      isPending: false,
    });
  });

  describe('usePayDuesTier convenience hook', () => {
    it('returns selected tier and methods', () => {
      usePayDuesStore.setState({
        selectedTier: 'standard',
        isPending: false,
      });

      const { result } = renderHook(() => usePayDuesTier());
      expect(result.current.selectedTier).toBe('standard');
      expect(result.current.isPending).toBe(false);
      expect(typeof result.current.onTierChange).toBe('function');
    });
  });
});
