import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  syncStorageMock,
  apiMock,
  updateMyProfileMock,
  upsertMyCampYearMock,
  loggerMock,
  upsertMock,
} = vi.hoisted(() => ({
  syncStorageMock: {
    getItem: vi.fn(),
    setItem: vi.fn(),
    removeItem: vi.fn(),
  },
  apiMock: {
    get: vi.fn(),
    patch: vi.fn(),
    post: vi.fn(),
    delete: vi.fn(),
  },
  updateMyProfileMock: vi.fn(),
  upsertMyCampYearMock: vi.fn(),
  loggerMock: { captureException: vi.fn(), warn: vi.fn() },
  upsertMock: vi.fn(),
}));

vi.mock('@/lib/mmkv-storage', () => ({
  syncStorage: syncStorageMock,
}));

vi.mock('@/lib/api', () => ({
  api: apiMock,
}));

vi.mock('@/lib/logger', () => ({
  logger: loggerMock,
}));

vi.mock('@/lib/queries/profiles', () => ({
  updateMyProfile: updateMyProfileMock,
  upsertMyCampYear: upsertMyCampYearMock,
}));

vi.mock('@/lib/supabase', () => ({
  apiBaseUrl: 'https://api.test',
  supabaseUrl: 'https://auth.test',
  supabase: {
    auth: { getSession: vi.fn().mockResolvedValue({ data: { session: { user: { id: 'user-1' } } }, error: null }) },
    from: vi.fn(() => ({
      upsert: upsertMock,
    })),
  },
}));

vi.mock('@/stores/auth-store', () => ({ useAuthStore: { getState: () => ({ session: { user: { id: 'user-1' } } }) } }));

import { supabase } from '@/lib/supabase';

import {
  clearOfflineMutations,
  discardOfflineMutation,
  exportOfflineMutations,
  enqueueOfflineMutation,
  flushOfflineMutations,
  getQueuedOfflineMutations,
  subscribeOfflineMutationQueue,
} from '@/lib/offline/mutation-queue';

let storedQueue: string | null = null;
function seedQueue(raw: string | null) {
  // Replay fixtures represent new owned entries. Historical unowned bytes are
  // exercised separately by the cold-restart integration regressions.
  try {
    const entries = JSON.parse(raw ?? 'null');
    if (Array.isArray(entries)) {
      const ownedKinds = ['bike-rental-request-v1', 'shift-signup-v1', 'shift-cancel-v1', 'shelter-invite-response-v1'];
      storedQueue = JSON.stringify(entries.map((entry) => ownedKinds.includes(entry.kind) && !('owner' in entry)
        ? { ...entry, owner: { authUserId: 'user-1', apiBaseUrl: 'https://api.test', supabaseUrl: 'https://auth.test' } } : entry));
      return;
    }
  } catch { /* Preserve malformed-input fixtures verbatim. */ }
  storedQueue = raw;
}

describe('offline mutation queue', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    storedQueue = null;
    syncStorageMock.getItem.mockImplementation(() => storedQueue);
    syncStorageMock.setItem.mockImplementation((_key: string, raw: string) => { storedQueue = raw; });
    syncStorageMock.removeItem.mockImplementation(() => { storedQueue = null; });
    upsertMock.mockResolvedValue({ error: null });
    updateMyProfileMock.mockResolvedValue({ data: { id: 'user-1' }, error: null });
    upsertMyCampYearMock.mockResolvedValue({ error: null });
    vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: { user: { id: 'user-1' } } }, error: null } as never);
    apiMock.get.mockResolvedValue({ id: 'user-1', profileBackend: 'legacy', profileWriteVersion: 1 });
    apiMock.patch.mockResolvedValue({ success: true });
    apiMock.post.mockResolvedValue({ success: true });
    apiMock.delete.mockResolvedValue({ success: true });
  });

  it('exports original unknown payloads and years without translating them', () => {
    const entry = {
      id: 'old',
      kind: 'future-kind',
      createdAt: '2020-01-01',
      payload: { year: 2019, nested: { private: 'kept' } },
    };
    seedQueue(JSON.stringify([entry]));
    expect(JSON.parse(exportOfflineMutations())).toEqual({
      version: 1,
      exportedAt: expect.any(String),
      mutations: [entry],
    });
    expect(getQueuedOfflineMutations()).toEqual([entry]);
  });

  it('removes only the selected pending entry and notifies subscribers', async () => {
    enqueueOfflineMutation({ kind: 'shift-signup-v1', payload: { shiftId: 'a' } });
    enqueueOfflineMutation({ kind: 'shift-signup-v1', payload: { shiftId: 'b' } });
    const [first, second] = getQueuedOfflineMutations();
    const listener = vi.fn();
    const unsubscribe = subscribeOfflineMutationQueue(listener);
    expect(await discardOfflineMutation(first.id)).toBe(true);
    expect(getQueuedOfflineMutations()).toEqual([second]);
    expect(listener).toHaveBeenCalledWith(1);
    expect(await discardOfflineMutation(first.id)).toBe(false);
    expect(await discardOfflineMutation(second.id)).toBe(true);
    unsubscribe();
  });

  it('waits for replay acknowledgement and preserves newly appended work during removal', async () => {
    enqueueOfflineMutation({ kind: 'bike-rental-request-v1', payload: { bikeTypeId: 'a' } });
    const first = getQueuedOfflineMutations()[0];
    let finish: () => void = () => {};
    apiMock.post.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const replay = flushOfflineMutations();
    await vi.waitFor(() => expect(apiMock.post).toHaveBeenCalledOnce());
    const removal = discardOfflineMutation(first.id);
    enqueueOfflineMutation({ kind: 'bike-rental-request-v1', payload: { bikeTypeId: 'b' } });
    const second = getQueuedOfflineMutations()[1];
    finish();
    expect(await replay).toBe(1);
    expect(await removal).toBe(false);
    expect(getQueuedOfflineMutations()).toEqual([second]);
    expect(apiMock.post).toHaveBeenCalledOnce();
  });

  it('returns empty queue for invalid JSON', () => {
    seedQueue('{bad-json');
    expect(getQueuedOfflineMutations()).toEqual([]);
  });

  it('returns zero when there are no queued mutations', async () => {
    seedQueue(null);
    await expect(flushOfflineMutations()).resolves.toBe(0);
  });

  it('enqueues and persists mutation payloads', () => {
    enqueueOfflineMutation({
      kind: 'bike-rental-request-v1',
      payload: { bikeTypeId: 'bike-1' },
    });

    expect(syncStorageMock.setItem).toHaveBeenCalledTimes(1);
    const [, raw] = syncStorageMock.setItem.mock.calls[0] as [string, string];
    const parsed = JSON.parse(raw) as Array<{ kind: string; payload: { bikeTypeId: string } }>;
    expect(parsed[0]?.kind).toBe('bike-rental-request-v1');
    expect(parsed[0]?.payload.bikeTypeId).toBe('bike-1');
  });

  it('notifies listeners with queue count changes', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeOfflineMutationQueue(listener);

    enqueueOfflineMutation({
      kind: 'shift-signup-v1',
      payload: { shiftId: 's1' },
    });
    clearOfflineMutations();
    unsubscribe();

    expect(listener).toHaveBeenNthCalledWith(1, 1);
    expect(listener).toHaveBeenNthCalledWith(2, 0);
  });

  it('flushes all supported mutation kinds and clears queue', async () => {
    seedQueue(
      JSON.stringify([
        {
          id: '1',
          createdAt: '2026-01-01T00:00:00.000Z',
          kind: 'packing-status',
          payload: { userId: 'u1', itemId: 'i1', status: 'packed', year: 2026 },
        },
        {
          id: '2',
          createdAt: '2026-01-01T00:00:00.000Z',
          kind: 'profile-update',
          payload: { userId: 'u1', data: { firstName: 'Nick' }, year: 2026 },
        },
        {
          id: '3',
          createdAt: '2026-01-01T00:00:00.000Z',
          kind: 'shelter-invite-response-v1',
          payload: { assignmentId: 'a1', accept: true },
        },
        {
          id: '4',
          createdAt: '2026-01-01T00:00:00.000Z',
          kind: 'bike-rental-request-v1',
          payload: { bikeTypeId: 'b1' },
        },
        {
          id: '5',
          createdAt: '2026-01-01T00:00:00.000Z',
          kind: 'shift-signup-v1',
          payload: { shiftId: 's1' },
        },
        {
          id: '6',
          createdAt: '2026-01-01T00:00:00.000Z',
          kind: 'shift-cancel-v1',
          payload: { signupId: 'sg1' },
        },
      ]),
    );

    const processed = await flushOfflineMutations();

    expect(processed).toBe(6);
    expect(updateMyProfileMock).toHaveBeenCalled();
    expect(upsertMyCampYearMock).toHaveBeenCalled();
    expect(apiMock.post).toHaveBeenCalledWith('/api/member/shelter/respond', {
      assignmentId: 'a1',
      accept: true,
    }, expect.objectContaining({ expectedAuthUserId: 'user-1', isCurrent: expect.any(Function) }));
    expect(apiMock.post).toHaveBeenCalledWith('/api/member/bikes', { bikeTypeId: 'b1' }, expect.objectContaining({ expectedAuthUserId: 'user-1', isCurrent: expect.any(Function) }));
    expect(apiMock.post).toHaveBeenCalledWith('/api/member/shifts', { shiftId: 's1' }, expect.objectContaining({ expectedAuthUserId: 'user-1', isCurrent: expect.any(Function) }));
    expect(apiMock.delete).toHaveBeenCalledWith('/api/member/shifts?signupId=sg1', undefined, expect.objectContaining({ expectedAuthUserId: 'user-1', isCurrent: expect.any(Function) }));
    expect(syncStorageMock.removeItem).toHaveBeenCalledWith('wafflecamp-offline-mutation-queue');
  });

  it('keeps failed mutations queued and logs exception', async () => {
    seedQueue(
      JSON.stringify([
        {
          id: '1',
          createdAt: '2026-01-01T00:00:00.000Z',
          kind: 'bike-rental-request-v1',
          payload: { bikeTypeId: 'b1' },
        },
        {
          id: '2',
          createdAt: '2026-01-01T00:00:00.000Z',
          kind: 'shift-signup-v1',
          payload: { shiftId: 's1' },
        },
      ]),
    );
    apiMock.post.mockRejectedValueOnce(new Error('network'));

    const processed = await flushOfflineMutations();

    expect(processed).toBe(0);
    expect(loggerMock.captureException).toHaveBeenCalled();
    expect(syncStorageMock.setItem).not.toHaveBeenCalled();
    const remaining = getQueuedOfflineMutations();
    expect(remaining).toHaveLength(2);
    expect(apiMock.post).toHaveBeenCalledTimes(1);
    expect(remaining[0]?.kind).toBe('bike-rental-request-v1');
  });

  it('keeps profile update queued when profile row is missing', async () => {
    seedQueue(
      JSON.stringify([
        {
          id: '1',
          createdAt: '2026-01-01T00:00:00.000Z',
          kind: 'profile-update',
          payload: { userId: 'u1', data: { firstName: 'Nick' }, year: 2026 },
        },
      ]),
    );
    updateMyProfileMock.mockResolvedValueOnce({ data: null, error: null });

    const processed = await flushOfflineMutations();

    expect(processed).toBe(0);
    expect(loggerMock.captureException).toHaveBeenCalled();
    expect(getQueuedOfflineMutations()).toHaveLength(1);
    expect(syncStorageMock.setItem).not.toHaveBeenCalled();
  });

  it('preserves the captured years and legacy payload fields until explicit migration', async () => {
    seedQueue(JSON.stringify([
      { id: 'old-profile', createdAt: '2026-10-09T00:00:00Z', kind: 'profile-update',
        payload: { userId: 'legacy-user', year: 2025, data: { ticketConfirmationNumber: 'ABC', hasWillCallTicket: false } } },
      { id: 'old-packing', createdAt: '2026-10-09T00:00:00Z', kind: 'packing-status',
        payload: { userId: 'legacy-user', year: 2024, itemId: 'legacy-item', status: 'packed' } },
    ]));
    expect(await flushOfflineMutations()).toBe(2);
    expect(upsertMyCampYearMock).toHaveBeenCalledWith(expect.anything(), 'legacy-user', 2025,
      { ticketConfirmationNumber: 'ABC', hasWillCallTicket: false });
    expect(upsertMock).toHaveBeenCalledWith(
      { user_id: 'legacy-user', item_id: 'legacy-item', year: 2024, status: 'packed' },
      { onConflict: 'user_id,item_id,year' },
    );
  });

  it('retains unknown mutation kinds for a compatible version', async () => {
    seedQueue(
      JSON.stringify([
        {
          id: '1',
          createdAt: '2026-01-01T00:00:00.000Z',
          kind: 'unknown-kind',
          payload: {},
        },
      ]),
    );

    const processed = await flushOfflineMutations();

    expect(processed).toBe(0);
    expect(getQueuedOfflineMutations()).toHaveLength(1);
    expect(loggerMock.captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        context: 'offline-mutation-flush',
        mutationKind: 'unknown-kind',
      }),
    );
    expect(apiMock.delete).not.toHaveBeenCalled();
  });
});


describe('offline queue concurrent replay', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    storedQueue = null;
    syncStorageMock.getItem.mockImplementation(() => storedQueue);
    syncStorageMock.setItem.mockImplementation((_key: string, raw: string) => { storedQueue = raw; });
    syncStorageMock.removeItem.mockImplementation(() => { storedQueue = null; });
    vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: { user: { id: 'user-1' } } }, error: null } as never);
    apiMock.get.mockResolvedValue({ id: 'user-1', profileBackend: 'legacy', profileWriteVersion: 1 });
    apiMock.patch.mockResolvedValue({ success: true });
    apiMock.post.mockResolvedValue({ success: true });
  });

  function deferredPost() {
    let resolve: (value: { success: boolean }) => void = () => {};
    let reject: (error: Error) => void = () => {};
    const promise = new Promise<{ success: boolean }>((res, rej) => { resolve = res; reject = rej; });
    apiMock.post.mockReturnValueOnce(promise);
    return { resolve, reject };
  }

  it('retains a newly queued edit while acknowledging an older successful request', async () => {
    enqueueOfflineMutation({ kind: 'bike-rental-request-v1', payload: { bikeTypeId: 'old-bike' } });
    const pending = deferredPost();
    const flush = flushOfflineMutations();
    await vi.waitFor(() => expect(apiMock.post).toHaveBeenCalledTimes(1));
    enqueueOfflineMutation({ kind: 'bike-rental-request-v1', payload: { bikeTypeId: 'new-bike' } });
    pending.resolve({ success: true });
    expect(await flush).toBe(1);
    expect(getQueuedOfflineMutations().map((entry) => entry.payload)).toEqual([{ bikeTypeId: 'new-bike' }]);
    expect(apiMock.post).toHaveBeenCalledTimes(1);
    expect(await flushOfflineMutations()).toBe(1);
    expect(getQueuedOfflineMutations()).toEqual([]);
  });

  it('coalesces overlapping flushes and dispatches a write only once', async () => {
    enqueueOfflineMutation({ kind: 'bike-rental-request-v1', payload: { bikeTypeId: 'bike' } });
    const pending = deferredPost();
    const first = flushOfflineMutations();
    const second = flushOfflineMutations();
    expect(first).toBe(second);
    await vi.waitFor(() => expect(apiMock.post).toHaveBeenCalledTimes(1));
    expect(apiMock.post).toHaveBeenCalledTimes(1);
    pending.resolve({ success: true });
    expect(await Promise.all([first, second])).toEqual([1, 1]);
    expect(getQueuedOfflineMutations()).toEqual([]);
  });

  it('retains both failed and newly enqueued edits in their original order', async () => {
    enqueueOfflineMutation({ kind: 'bike-rental-request-v1', payload: { bikeTypeId: 'old-bike' } });
    const pending = deferredPost();
    const flush = flushOfflineMutations();
    await vi.waitFor(() => expect(apiMock.post).toHaveBeenCalledTimes(1));
    enqueueOfflineMutation({ kind: 'bike-rental-request-v1', payload: { bikeTypeId: 'new-bike' } });
    pending.reject(new Error('offline'));
    expect(await flush).toBe(0);
    expect(getQueuedOfflineMutations().map((entry) => entry.payload)).toEqual([
      { bikeTypeId: 'old-bike' }, { bikeTypeId: 'new-bike' },
    ]);
  });

  it.each(['success', 'failure'])('does not restore or continue an old queue after clearing during %s', async (outcome) => {
    enqueueOfflineMutation({ kind: 'bike-rental-request-v1', payload: { bikeTypeId: 'old-bike' } });
    enqueueOfflineMutation({ kind: 'bike-rental-request-v1', payload: { bikeTypeId: 'old-next-bike' } });
    const pending = deferredPost();
    const flush = flushOfflineMutations();
    await vi.waitFor(() => expect(apiMock.post).toHaveBeenCalledTimes(1));
    clearOfflineMutations();
    enqueueOfflineMutation({ kind: 'bike-rental-request-v1', payload: { bikeTypeId: 'new-account-bike' } });
    if (outcome === 'success') pending.resolve({ success: true });
    else pending.reject(new Error('old request failed'));
    expect(await flush).toBe(0);
    expect(apiMock.post).toHaveBeenCalledTimes(1);
    expect(getQueuedOfflineMutations().map((entry) => entry.payload)).toEqual([{ bikeTypeId: 'new-account-bike' }]);
    expect(await flushOfflineMutations()).toBe(1);
  });

  it('waits for a cleared generation before replaying a new queue, without sharing its result', async () => {
    enqueueOfflineMutation({ kind: 'bike-rental-request-v1', payload: { bikeTypeId: 'old-bike' } });
    const pending = deferredPost();
    const oldFlush = flushOfflineMutations();
    await vi.waitFor(() => expect(apiMock.post).toHaveBeenCalledTimes(1));
    clearOfflineMutations();
    enqueueOfflineMutation({ kind: 'bike-rental-request-v1', payload: { bikeTypeId: 'new-bike' } });
    const newFlush = flushOfflineMutations();
    expect(apiMock.post).toHaveBeenCalledTimes(1);
    pending.resolve({ success: true });
    expect(await oldFlush).toBe(0);
    expect(await newFlush).toBe(1);
    expect(apiMock.post).toHaveBeenNthCalledWith(2, '/api/member/bikes', { bikeTypeId: 'new-bike' }, expect.objectContaining({ expectedAuthUserId: 'user-1', isCurrent: expect.any(Function) }));
    expect(getQueuedOfflineMutations()).toEqual([]);
  });

  it('does not start a second profile write after the queue is cleared', async () => {
    enqueueOfflineMutation({ kind: 'profile-update', payload: { userId: 'old-user', data: { firstName: 'Jane' }, year: 2026 } });
    let resolve: (value: { data: { id: string }; error: null }) => void = () => {};
    updateMyProfileMock.mockReturnValueOnce(new Promise((res) => { resolve = res; }));
    const flush = flushOfflineMutations();
    await vi.waitFor(() => expect(updateMyProfileMock).toHaveBeenCalledTimes(1));
    clearOfflineMutations();
    resolve({ data: { id: 'old-user' }, error: null });
    expect(await flush).toBe(0);
    expect(upsertMyCampYearMock).not.toHaveBeenCalled();
    expect(getQueuedOfflineMutations()).toEqual([]);
  });

  it('stops before a newer profile edit when its older edit fails', async () => {
    enqueueOfflineMutation({ kind: 'profile-update', payload: { userId: 'user', data: { firstName: 'Old' }, year: 2026 } });
    enqueueOfflineMutation({ kind: 'profile-update', payload: { userId: 'user', data: { firstName: 'New' }, year: 2026 } });
    updateMyProfileMock.mockRejectedValueOnce(new Error('temporarily unavailable'));
    expect(await flushOfflineMutations()).toBe(0);
    expect(updateMyProfileMock).toHaveBeenCalledTimes(1);
    expect(getQueuedOfflineMutations()).toHaveLength(2);
    updateMyProfileMock.mockResolvedValue({ data: { id: 'user' }, error: null });
    upsertMyCampYearMock.mockResolvedValue({ error: null });
    expect(await flushOfflineMutations()).toBe(2);
    expect(updateMyProfileMock).toHaveBeenNthCalledWith(2, expect.anything(), 'user', { firstName: 'Old' });
    expect(updateMyProfileMock).toHaveBeenNthCalledWith(3, expect.anything(), 'user', { firstName: 'New' });
  });

  it('persists each success before continuing, so a failed next write cannot resurrect it', async () => {
    enqueueOfflineMutation({ kind: 'bike-rental-request-v1', payload: { bikeTypeId: 'first' } });
    enqueueOfflineMutation({ kind: 'bike-rental-request-v1', payload: { bikeTypeId: 'second' } });
    vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: { user: { id: 'user-1' } } }, error: null } as never);
    apiMock.get.mockResolvedValue({ id: 'user-1', profileBackend: 'legacy', profileWriteVersion: 1 });
    apiMock.patch.mockResolvedValue({ success: true });
    apiMock.post.mockResolvedValueOnce({ success: true }).mockImplementationOnce(async () => {
      expect(getQueuedOfflineMutations().map((entry) => entry.payload)).toEqual([{ bikeTypeId: 'second' }]);
      throw new Error('second write failed');
    });
    expect(await flushOfflineMutations()).toBe(1);
    expect(getQueuedOfflineMutations().map((entry) => entry.payload)).toEqual([{ bikeTypeId: 'second' }]);
  });
});


describe('versioned profile replay boundary', () => {
  const write = {
    authUserId: 'user-1', profileId: 'canonical-profile', backend: 'playaos' as const,
    apiBaseUrl: 'https://api.test', year: 2030, patch: { yearsAttended: [2025], phone: null },
  };
  beforeEach(() => {
    vi.resetAllMocks();
    storedQueue = null;
    syncStorageMock.getItem.mockImplementation(() => storedQueue);
    syncStorageMock.setItem.mockImplementation((_key: string, raw: string) => { storedQueue = raw; });
    syncStorageMock.removeItem.mockImplementation(() => { storedQueue = null; });
    vi.mocked(supabase.auth.getSession).mockResolvedValue({ data: { session: { user: { id: 'user-1' } } }, error: null } as never);
    apiMock.get.mockResolvedValue({ id: 'canonical-profile', profileBackend: 'playaos', profileYear: 2031, profileWriteVersion: 1 });
    apiMock.patch.mockResolvedValue({ success: true });
  });
  it('replays API edits with their captured year, even after the active year changes', async () => {
    enqueueOfflineMutation({ kind: 'profile-api-v1', payload: write });
    expect(await flushOfflineMutations()).toBe(1);
    expect(apiMock.patch).toHaveBeenCalledWith('/api/member/profile', {
      yearsAttended: [2025], phone: null, year: 2030,
      expectedProfileId: 'canonical-profile', expectedBackend: 'playaos',
    }, expect.objectContaining({ expectedAuthUserId: expect.any(String) }));
    expect(updateMyProfileMock).not.toHaveBeenCalled();
    expect(getQueuedOfflineMutations()).toEqual([]);
  });
  it('retains legacy edits and newer entries instead of replaying them on PlayaOS', async () => {
    enqueueOfflineMutation({ kind: 'profile-update', payload: { userId: 'legacy', data: { bio: 'old' }, year: 2025 } });
    enqueueOfflineMutation({ kind: 'profile-api-v1', payload: write });
    const before = getQueuedOfflineMutations();
    expect(await flushOfflineMutations()).toBe(0);
    expect(getQueuedOfflineMutations()).toEqual(before);
    expect(updateMyProfileMock).not.toHaveBeenCalled();
    expect(apiMock.patch).not.toHaveBeenCalled();
  });
  it('retains account/host mismatch entries without dispatching', async () => {
    enqueueOfflineMutation({ kind: 'profile-api-v1', payload: { ...write, apiBaseUrl: 'https://other.test' } });
    expect(await flushOfflineMutations()).toBe(0);
    expect(getQueuedOfflineMutations()).toHaveLength(1);
    expect(apiMock.patch).not.toHaveBeenCalled();
  });
  it('does not dispatch when the queue is cleared during preflight', async () => {
    let resolve: (profile: unknown) => void = () => {};
    apiMock.get.mockReturnValueOnce(new Promise((res) => { resolve = res; }));
    enqueueOfflineMutation({ kind: 'profile-api-v1', payload: write });
    const flushing = flushOfflineMutations();
    await vi.waitFor(() => expect(apiMock.get).toHaveBeenCalled());
    clearOfflineMutations();
    resolve({ id: 'canonical-profile', profileBackend: 'playaos', profileWriteVersion: 1 });
    expect(await flushing).toBe(0);
    expect(apiMock.patch).not.toHaveBeenCalled();
    expect(getQueuedOfflineMutations()).toEqual([]);
  });
});

describe('versioned packing replay', () => {
  let stored: string | null;
  const write = { authUserId:'user-1',apiBaseUrl:'https://api.test',writeContext:{profileId:'profile-1',backend:'playaos' as const,year:2026,writeVersion:1 as const},itemId:'base/item',status:'packed' };
  const list = {year:2026,writeContext:write.writeContext,categories:[],items:[]};
  beforeEach(()=>{
    stored=null;
    syncStorageMock.getItem.mockImplementation(()=>stored);
    syncStorageMock.setItem.mockImplementation((_key:string,raw:string)=>{stored=raw;});
    syncStorageMock.removeItem.mockImplementation(()=>{stored=null;});
    apiMock.get.mockReset().mockResolvedValue(list);
    apiMock.patch.mockReset().mockResolvedValue({});
    vi.mocked(supabase.auth.getSession).mockResolvedValue({data:{session:{user:{id:'user-1'}}},error:null} as never);
  });
  it('acknowledges only a verified packing API save',async()=>{
    enqueueOfflineMutation({kind:'packing-api-v1',payload:write});
    expect(await flushOfflineMutations()).toBe(1);
    expect(apiMock.patch).toHaveBeenCalledWith('/api/member/packing/base%2Fitem',{status:'packed',isCustom:false,writeContext:write.writeContext});
    expect(getQueuedOfflineMutations()).toEqual([]);
  });
  it('retains mismatched year and following edits unchanged for export',async()=>{
    apiMock.get.mockResolvedValue({...list,year:2027,writeContext:{...write.writeContext,year:2027}});
    enqueueOfflineMutation({kind:'packing-api-v1',payload:write});
    enqueueOfflineMutation({kind:'packing-api-v1',payload:{...write,status:'have'}});
    const before=getQueuedOfflineMutations();
    expect(await flushOfflineMutations()).toBe(0);
    expect(getQueuedOfflineMutations()).toEqual(before);
    expect(JSON.parse(exportOfflineMutations()).mutations).toEqual(before);
    expect(apiMock.patch).not.toHaveBeenCalled();
  });
  it('does not dispatch after queue clear during preflight',async()=>{
    let resolve:(value:unknown)=>void=()=>{};
    apiMock.get.mockReturnValueOnce(new Promise(res=>{resolve=res;}));
    enqueueOfflineMutation({kind:'packing-api-v1',payload:write});
    const flushing=flushOfflineMutations();
    await vi.waitFor(()=>expect(apiMock.get).toHaveBeenCalled());
    clearOfflineMutations();resolve(list);
    expect(await flushing).toBe(0);
    expect(apiMock.patch).not.toHaveBeenCalled();
    expect(getQueuedOfflineMutations()).toEqual([]);
  });
});
