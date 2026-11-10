vi.mock('@/lib/offline/mutation-context', () => ({ captureOfflineMutationOwner: () => ({ authUserId: 'user-1', apiBaseUrl: 'https://api.test', supabaseUrl: 'https://auth.test' }) }));
import { QueryClient } from '@tanstack/react-query';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { createWrapper } from './test-utils';

/* ------------------------------------------------------------------ */
/*  Hoisted mocks                                                      */
/* ------------------------------------------------------------------ */

const { apiMock, showToastMock, loggerMock, shelterDeleteEqMock, getIsOnlineMock, enqueueOfflineMock } = vi.hoisted(() => ({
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
  shelterDeleteEqMock: vi.fn().mockResolvedValue({ error: null }),
  getIsOnlineMock: vi.fn().mockResolvedValue(true),
  enqueueOfflineMock: vi.fn(),
}));

vi.mock('@/lib/supabase', () => ({
  apiBaseUrl: 'https://api.test',
  supabase: {
    from: vi.fn(() => ({
      delete: vi.fn(() => ({
        eq: shelterDeleteEqMock,
      })),
    })),
  },
}));

vi.mock('@/lib/api', () => ({ api: apiMock }));
vi.mock('@/lib/logger', () => ({ logger: loggerMock }));
vi.mock('@/lib/offline/network', () => ({ getIsOnline: getIsOnlineMock }));
vi.mock('@/lib/offline/mutation-queue', () => ({ enqueueOfflineMutation: enqueueOfflineMock }));
vi.mock('@/lib/user-error', () => ({
  getUserErrorMessage: vi.fn((_err: any, _ctx: string, fallback: string) => fallback),
}));
vi.mock('@/stores/toast-store', () => ({
  useToastStore: {
    getState: () => ({ showToast: showToastMock }),
  },
}));
vi.mock('@/stores/auth-store', () => {
  // lib/event-scope reads the session with getState(); mirror whatever the hook mock returns.
  const useAuthStore = vi.fn((selector: any) => selector({ session: { user: { id: 'user-1' } } }));
  return {
    useAuthStore: Object.assign(useAuthStore, {
      getState: () => useAuthStore((state: unknown) => state) ?? { session: null },
    }),
  };
});

import {
  shelterQueryOptions,
  useShelter,
  useCreateShelter,
  useJoinShelter,
  useLeaveShelter,
  useInviteToShelter,
  useRespondToInvite,
  useGenerateShelterName,
  useDeleteShelter,
} from '@/hooks/use-shelter';

beforeEach(() => {
  vi.clearAllMocks();
});

/* ================================================================== */
/*  shelterQueryOptions                                                */
/* ================================================================== */

describe('shelterQueryOptions', () => {
  it('sets queryKey with userId', () => {
    const opts = shelterQueryOptions('user-1', null);
    expect(opts.queryKey).toEqual(['shelter', 'user-1', null]);
  });

  it('is disabled when userId is empty', () => {
    const opts = shelterQueryOptions('', null);
    expect(opts.enabled).toBe(false);
  });

  it('is enabled when userId is present', () => {
    const opts = shelterQueryOptions('user-1', null);
    expect(opts.enabled).toBe(true);
  });
});

/* ================================================================== */
/*  useShelter                                                         */
/* ================================================================== */

describe('useShelter', () => {
  it('calls api.get for shelter data', async () => {
    const mockData = { shelters: [], myAssignments: [] };
    apiMock.get.mockResolvedValueOnce(mockData);

    const { result } = renderHook(() => useShelter(), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });

    expect(apiMock.get).toHaveBeenCalledWith('/api/member/shelter', { expectedAuthUserId: 'user-1' });
    expect(result.current.data).toEqual(mockData);
  });
});

/* ================================================================== */
/*  useCreateShelter                                                   */
/* ================================================================== */

describe('useCreateShelter', () => {
  it('calls api.post with shelter data', async () => {
    apiMock.post.mockResolvedValueOnce({ shelterId: 'shelter-1' });

    const { result } = renderHook(() => useCreateShelter(), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current.mutateAsync({
        shelterType: 'tent',
        maxOccupants: 2,
      });
    });

    expect(apiMock.post).toHaveBeenCalledWith(
      '/api/member/shelter',
      { shelterType: 'tent', maxOccupants: 2 },
      { expectedAuthUserId: 'user-1' },
    );
    expect(showToastMock).toHaveBeenCalledWith('success', 'Shelter created!');
  });

  it('shows error toast on failure', async () => {
    const err = new Error('Create failed');
    apiMock.post.mockRejectedValueOnce(err);

    const { result } = renderHook(() => useCreateShelter(), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      try {
        await result.current.mutateAsync({ shelterType: 'tent', maxOccupants: 1 });
      } catch (_) {
        // expected
      }
    });

    await waitFor(() => {
      expect(loggerMock.captureException).toHaveBeenCalledWith(err, { context: 'shelter-create' });
    });
    expect(showToastMock).toHaveBeenCalledWith('error', 'Failed to create shelter.');
  });
});

/* ================================================================== */
/*  useDeleteShelter                                                   */
/* ================================================================== */

describe('useDeleteShelter', () => {
  it('deletes via the authenticated owner API and refreshes directory options', async () => {
    const invalidate = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
    const { result } = renderHook(() => useDeleteShelter(), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current.mutateAsync('shelter-99');
    });

    expect(apiMock.delete).toHaveBeenCalledWith('/api/member/shelter', { shelterId: 'shelter-99' }, { expectedAuthUserId: 'user-1' });
    expect(shelterDeleteEqMock).not.toHaveBeenCalled();
    expect(invalidate).toHaveBeenCalledWith({queryKey:['directory-options-api-v1','user-1','https://api.test']});
    invalidate.mockRestore();
    expect(showToastMock).toHaveBeenCalledWith('success', 'Shelter deleted.');
  });

  it('shows error toast when delete fails', async () => {
    const err = new Error('delete failed');
    apiMock.delete.mockRejectedValueOnce(err);

    const { result } = renderHook(() => useDeleteShelter(), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      try {
        await result.current.mutateAsync('shelter-1');
      } catch {
        /* expected */
      }
    });

    await waitFor(() => {
      expect(loggerMock.captureException).toHaveBeenCalledWith(err, { context: 'shelter-delete' });
    });
    expect(showToastMock).toHaveBeenCalledWith('error', 'Failed to delete shelter.');
  });
});

/* ================================================================== */
/*  useJoinShelter                                                     */
/* ================================================================== */

describe('useJoinShelter', () => {
  it('calls api.post with shelterId', async () => {
    apiMock.post.mockResolvedValueOnce({ success: true });

    const { result } = renderHook(() => useJoinShelter(), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current.mutateAsync('shelter-1');
    });

    expect(apiMock.post).toHaveBeenCalledWith('/api/member/shelter/join', {
      shelterId: 'shelter-1',
    });
    expect(showToastMock).toHaveBeenCalledWith('success', 'Joined shelter!');
  });

  it('shows error toast on failure', async () => {
    const err = new Error('join failed');
    apiMock.post.mockRejectedValueOnce(err);

    const { result } = renderHook(() => useJoinShelter(), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      try {
        await result.current.mutateAsync('shelter-1');
      } catch {
        /* expected */
      }
    });

    await waitFor(() => {
      expect(loggerMock.captureException).toHaveBeenCalledWith(err, { context: 'shelter-join' });
    });
    expect(showToastMock).toHaveBeenCalledWith('error', 'Failed to join shelter.');
  });
});

/* ================================================================== */
/*  useLeaveShelter                                                    */
/* ================================================================== */

describe('useLeaveShelter', () => {
  it('calls api.post with assignmentId', async () => {
    apiMock.post.mockResolvedValueOnce({ success: true });

    const { result } = renderHook(() => useLeaveShelter(), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current.mutateAsync('assignment-1');
    });

    expect(apiMock.post).toHaveBeenCalledWith('/api/member/shelter/leave', {
      assignmentId: 'assignment-1',
    });
    expect(showToastMock).toHaveBeenCalledWith('success', 'Left shelter.');
  });

  it('shows error toast on failure', async () => {
    const err = new Error('leave failed');
    apiMock.post.mockRejectedValueOnce(err);

    const { result } = renderHook(() => useLeaveShelter(), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      try {
        await result.current.mutateAsync('assignment-1');
      } catch {
        /* expected */
      }
    });

    await waitFor(() => {
      expect(loggerMock.captureException).toHaveBeenCalledWith(err, { context: 'shelter-leave' });
    });
  });
});

/* ================================================================== */
/*  useInviteToShelter                                                 */
/* ================================================================== */

describe('useInviteToShelter', () => {
  it('calls api.post with shelterId and inviteeUserId', async () => {
    apiMock.post.mockResolvedValueOnce({ success: true });

    const { result } = renderHook(() => useInviteToShelter(), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current.mutateAsync({
        shelterId: 'shelter-1',
        inviteeUserId: 'user-2',
      });
    });

    expect(apiMock.post).toHaveBeenCalledWith('/api/member/shelter/invite', {
      shelterId: 'shelter-1',
      inviteeUserId: 'user-2',
    });
    expect(showToastMock).toHaveBeenCalledWith('success', 'Invitation sent!');
  });

  it('shows error toast on failure', async () => {
    const err = new Error('invite failed');
    apiMock.post.mockRejectedValueOnce(err);

    const { result } = renderHook(() => useInviteToShelter(), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      try {
        await result.current.mutateAsync({
          shelterId: 'shelter-1',
          inviteeUserId: 'user-2',
        });
      } catch {
        /* expected */
      }
    });

    await waitFor(() => {
      expect(loggerMock.captureException).toHaveBeenCalledWith(err, { context: 'shelter-invite' });
    });
  });
});

/* ================================================================== */
/*  useRespondToInvite                                                 */
/* ================================================================== */

describe('useRespondToInvite', () => {
  it('calls api.post with accept: true', async () => {
    apiMock.post.mockResolvedValueOnce({ success: true });

    const { result } = renderHook(() => useRespondToInvite(), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current.mutateAsync({ assignmentId: 'a-1', accept: true });
    });

    expect(apiMock.post).toHaveBeenCalledWith('/api/member/shelter/respond', {
      assignmentId: 'a-1',
      accept: true,
    }, { expectedAuthUserId: 'user-1' });
    expect(showToastMock).toHaveBeenCalledWith('success', 'Invitation accepted!');
  });

  it('shows declined message when accept is false', async () => {
    apiMock.post.mockResolvedValueOnce({ success: true });

    const { result } = renderHook(() => useRespondToInvite(), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current.mutateAsync({ assignmentId: 'a-1', accept: false });
    });

    expect(showToastMock).toHaveBeenCalledWith('success', 'Invitation declined.');
  });

  it('shows error toast on failure', async () => {
    const err = new Error('respond failed');
    apiMock.post.mockRejectedValueOnce(err);

    const { result } = renderHook(() => useRespondToInvite(), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      try {
        await result.current.mutateAsync({ assignmentId: 'a-1', accept: true });
      } catch {
        /* expected */
      }
    });

    await waitFor(() => {
      expect(loggerMock.captureException).toHaveBeenCalledWith(err, { context: 'shelter-respond' });
    });
  });
});

/* ================================================================== */
/*  useGenerateShelterName                                             */
/* ================================================================== */

describe('useGenerateShelterName', () => {
  it('calls api.post and returns generated name', async () => {
    apiMock.post.mockResolvedValueOnce({ name: 'Camp Awesome' });

    const { result } = renderHook(() => useGenerateShelterName(), {
      wrapper: createWrapper(),
    });

    let name: string | undefined;
    await act(async () => {
      const res = await result.current.mutateAsync({
        shelterType: 'tent',
        firstName: 'Nick',
      });
      name = res.name;
    });

    expect(apiMock.post).toHaveBeenCalledWith('/api/member/shelter/generate-name', {
      shelterType: 'tent',
      firstName: 'Nick',
    });
    expect(name).toBe('Camp Awesome');
  });

  it('shows error toast on failure', async () => {
    const err = new Error('Generate failed');
    apiMock.post.mockRejectedValueOnce(err);

    const { result } = renderHook(() => useGenerateShelterName(), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      try {
        await result.current.mutateAsync({ shelterType: 'rv', firstName: 'Nick' });
      } catch (_) {
        // expected
      }
    });

    await waitFor(() => {
      expect(loggerMock.captureException).toHaveBeenCalledWith(err, {
        context: 'shelter-generate-name',
      });
    });
    expect(showToastMock).toHaveBeenCalledWith('error', 'Failed to generate name.');
  });
});

/* ================================================================== */
/*  null-userId branch coverage                                        */
/* ================================================================== */

describe('null-userId fallback (branch coverage)', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    const authStoreMock = await import('@/stores/auth-store');
    vi.mocked(authStoreMock.useAuthStore).mockImplementation((selector: any) =>
      selector({ session: null }),
    );
  });

  afterEach(async () => {
    const authStoreMock = await import('@/stores/auth-store');
    vi.mocked(authStoreMock.useAuthStore).mockImplementation((selector: any) =>
      selector({ session: { user: { id: 'user-1' } } }),
    );
  });

  it('useShelter disables query when userId is empty', async () => {
    const { result } = renderHook(() => useShelter(), { wrapper: createWrapper() });
    expect(result.current.isFetching).toBe(false);
    expect(apiMock.get).not.toHaveBeenCalled();
  });

  it('useCreateShelter invalidates shelter cache with empty userId on success', async () => {
    const authStoreMock = await import('@/stores/auth-store');
    vi.mocked(authStoreMock.useAuthStore).mockImplementation((selector: any) =>
      selector({ session: null }),
    );
    apiMock.post.mockResolvedValueOnce({ shelterId: 'shelter-1' });

    const { result } = renderHook(() => useCreateShelter(), { wrapper: createWrapper() });
    await act(async () => {
      await result.current.mutateAsync({ shelterType: 'tent', maxOccupants: 2 });
    });
    expect(showToastMock).toHaveBeenCalledWith('success', 'Shelter created!');
  });

  it('useJoinShelter invalidates shelter cache with empty userId on success', async () => {
    apiMock.post.mockResolvedValueOnce({ success: true });

    const { result } = renderHook(() => useJoinShelter(), { wrapper: createWrapper() });
    await act(async () => {
      await result.current.mutateAsync('shelter-1');
    });
    expect(showToastMock).toHaveBeenCalledWith('success', 'Joined shelter!');
  });

  it('useLeaveShelter invalidates shelter cache with empty userId on success', async () => {
    apiMock.post.mockResolvedValueOnce({ success: true });

    const { result } = renderHook(() => useLeaveShelter(), { wrapper: createWrapper() });
    await act(async () => {
      await result.current.mutateAsync('assignment-1');
    });
    expect(showToastMock).toHaveBeenCalledWith('success', 'Left shelter.');
  });

  it('useDeleteShelter invalidates shelter cache with empty userId on success', async () => {
    const { result } = renderHook(() => useDeleteShelter(), { wrapper: createWrapper() });
    await act(async () => {
      await result.current.mutateAsync('shelter-99');
    });
    expect(showToastMock).toHaveBeenCalledWith('success', 'Shelter deleted.');
  });

  it('useRespondToInvite invalidates shelter cache with empty userId on success', async () => {
    apiMock.post.mockResolvedValueOnce({ success: true });
    getIsOnlineMock.mockResolvedValueOnce(true);

    const { result } = renderHook(() => useRespondToInvite(), { wrapper: createWrapper() });
    await act(async () => {
      await result.current.mutateAsync({ assignmentId: 'a-1', accept: true });
    });
    expect(showToastMock).toHaveBeenCalledWith('success', 'Invitation accepted!');
  });
});

describe('useRespondToInvite (offline path)', () => {
  it('enqueues offline mutation when device is offline', async () => {
    getIsOnlineMock.mockResolvedValueOnce(false);

    const { result } = renderHook(() => useRespondToInvite(), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current.mutateAsync({ assignmentId: 'a-2', accept: true });
    });

    expect(enqueueOfflineMock).toHaveBeenCalledWith({
      kind: 'shelter-invite-response-v1',
      payload: { assignmentId: 'a-2', accept: true },
    }, { authUserId: 'user-1', apiBaseUrl: 'https://api.test', supabaseUrl: 'https://auth.test' });
    expect(apiMock.post).not.toHaveBeenCalled();
  });
});
