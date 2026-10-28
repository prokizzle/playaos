import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { createWrapper } from './test-utils';

const { openUrlMock, signOutMock, apiMock, loggerMock } = vi.hoisted(() => ({
  openUrlMock: vi.fn(), signOutMock: vi.fn(), apiMock: { delete: vi.fn() },
  loggerMock: { captureException: vi.fn() },
}));
vi.mock('@/lib/browser', () => ({ openUrl: openUrlMock }));
vi.mock('@/lib/api', () => ({ api: apiMock }));
vi.mock('@/hooks/use-sign-out', () => ({ signOut: signOutMock }));
vi.mock('@/lib/logger', () => ({ logger: loggerMock }));
import { useDeleteAccount } from '@/hooks/use-delete-account';
import { URLS } from '@/lib/urls';

beforeEach(() => {
  vi.clearAllMocks();
  openUrlMock.mockReset().mockResolvedValue(undefined);
});

describe('account deletion website handoff', () => {
  it('opens the configured member website flow without claiming deletion or logging out', async () => {
    const { result } = renderHook(() => useDeleteAccount(), { wrapper: createWrapper() });
    await act(async () => { await result.current.mutateAsync(); });
    expect(openUrlMock).toHaveBeenCalledExactlyOnceWith(URLS.memberDeleteAccount);
    expect(apiMock.delete).not.toHaveBeenCalled();
    expect(signOutMock).not.toHaveBeenCalled();
    expect(result.current.data).toBeUndefined();
  });

  it('reports browser failures and preserves the native session for retry', async () => {
    const error = new Error('Browser unavailable');
    openUrlMock.mockRejectedValueOnce(error);
    const { result } = renderHook(() => useDeleteAccount(), { wrapper: createWrapper() });
    await act(async () => { await expect(result.current.mutateAsync()).rejects.toThrow('Browser unavailable'); });
    expect(loggerMock.captureException).toHaveBeenCalledWith(error, { context: 'delete-account' });
    expect(signOutMock).not.toHaveBeenCalled();
  });
});
