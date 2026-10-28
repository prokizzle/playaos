import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { createWrapper } from './test-utils';

const { apiMock } = vi.hoisted(() => ({
  apiMock: { delete: vi.fn() },
}));

vi.mock('@/lib/api', () => ({ api: apiMock }));

import { useDeleteDraft } from '@/hooks/use-delete-draft';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('useDeleteDraft', () => {
  it('calls DELETE /api/member/application on mutate', async () => {
    apiMock.delete.mockResolvedValueOnce({ success: true });

    const { result } = renderHook(() => useDeleteDraft(), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current.mutateAsync();
    });

    expect(apiMock.delete).toHaveBeenCalledWith('/api/member/application');
  });

  it('propagates error when delete fails', async () => {
    const err = new Error('delete failed');
    apiMock.delete.mockRejectedValueOnce(err);

    const { result } = renderHook(() => useDeleteDraft(), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await expect(result.current.mutateAsync()).rejects.toThrow('delete failed');
    });
  });
});
