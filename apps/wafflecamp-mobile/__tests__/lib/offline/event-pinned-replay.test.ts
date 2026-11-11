/**
 * The offline queue replays an edit against the event it was saved for (ADR-132,
 * playa-0i3qp.11.4.7): never today's pick, never a year from the device clock or `createdAt`.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { storage, apiMock, upsertMock } = vi.hoisted(() => ({
  storage: { value: null as string | null },
  apiMock: { get: vi.fn(), patch: vi.fn(), post: vi.fn(), delete: vi.fn() },
  upsertMock: vi.fn(),
}));

vi.mock('@/lib/mmkv-storage', () => ({
  syncStorage: {
    getItem: () => storage.value,
    setItem: (_key: string, raw: string) => {
      storage.value = raw;
    },
    removeItem: () => {
      storage.value = null;
    },
  },
}));
vi.mock('@/lib/api', () => ({ api: apiMock }));
vi.mock('@/lib/logger', () => ({ logger: { captureException: vi.fn(), warn: vi.fn() } }));
vi.mock('@/lib/queries/profiles', () => ({
  updateMyProfile: vi.fn().mockResolvedValue({ data: { id: 'user-1' }, error: null }),
  upsertMyCampYear: vi.fn().mockResolvedValue({ error: null }),
}));
vi.mock('@/lib/supabase', () => ({
  apiBaseUrl: 'https://api.test',
  supabaseUrl: 'https://auth.test',
  supabase: {
    auth: {
      getSession: vi
        .fn()
        .mockResolvedValue({ data: { session: { user: { id: 'user-1' } } }, error: null }),
    },
    from: vi.fn(() => ({ upsert: upsertMock })),
  },
}));
vi.mock('@/stores/auth-store', () => ({
  useAuthStore: { getState: () => ({ session: { user: { id: 'user-1' } } }) },
}));

import {
  enqueueOfflineMutation,
  flushOfflineMutations,
  getQueuedOfflineMutations,
} from '@/lib/offline/mutation-queue';
import { REPLAY_NOTICE } from '@/lib/offline/replay-notice';
import { useEventScopeStore } from '@/stores/event-scope-store';

const PINNED = 'event-pinned';
const PICKED_LATER = 'event-picked-later';
const packingContext = {
  profileId: 'profile-1',
  backend: 'playaos' as const,
  year: 2026,
  eventId: PINNED,
  writeVersion: 1 as const,
};
const packingWrite = {
  authUserId: 'user-1',
  apiBaseUrl: 'https://api.test',
  writeContext: packingContext,
  itemId: 'base/item',
  itemName: 'Tent',
  status: 'packed',
};
const profileWrite = {
  authUserId: 'user-1',
  profileId: 'profile-1',
  backend: 'playaos' as const,
  apiBaseUrl: 'https://api.test',
  year: null,
  eventId: PINNED,
  patch: { arrivalDate: '2026-08-25' },
};

beforeEach(() => {
  storage.value = null;
  apiMock.get.mockReset();
  apiMock.patch.mockReset().mockResolvedValue({});
  upsertMock.mockReset().mockResolvedValue({ error: null });
  // The member has since picked another event: replay must not follow it.
  useEventScopeStore.setState({ selectedEventId: PICKED_LATER });
});

describe('event-pinned offline replay', () => {
  it('replays a packing edit against its pinned event after the pick changed', async () => {
    apiMock.get.mockResolvedValue({
      year: 2026,
      writeContext: packingContext,
      categories: [],
      items: [],
    });
    enqueueOfflineMutation({ kind: 'packing-api-v1', payload: packingWrite });
    expect(await flushOfflineMutations()).toBe(1);
    expect(apiMock.get).toHaveBeenCalledWith(
      `/api/member/packing?eventId=${PINNED}`,
      expect.anything(),
    );
    expect(apiMock.patch).toHaveBeenCalledWith('/api/member/packing/base%2Fitem', {
      status: 'packed',
      isCustom: false,
      writeContext: packingContext,
    });
    expect(JSON.stringify(apiMock.get.mock.calls)).not.toContain(PICKED_LATER);
  });

  it('replays a profile edit against its pinned event, without a year it never had', async () => {
    apiMock.get.mockResolvedValue({
      id: 'profile-1',
      profileBackend: 'playaos',
      profileWriteVersion: 1,
      profileYear: null,
      profileEventId: PINNED,
    });
    enqueueOfflineMutation({ kind: 'profile-api-v1', payload: profileWrite });
    expect(await flushOfflineMutations()).toBe(1);
    expect(apiMock.get).toHaveBeenCalledWith(
      `/api/member/profile?eventId=${PINNED}`,
      expect.anything(),
    );
    expect(apiMock.patch).toHaveBeenCalledWith('/api/member/profile', {
      arrivalDate: '2026-08-25',
      eventId: PINNED,
      expectedProfileId: 'profile-1',
      expectedBackend: 'playaos',
    }, expect.objectContaining({ expectedAuthUserId: expect.any(String) }));
  });

  it('keeps a packing edit when the server binds the list to another event', async () => {
    apiMock.get.mockResolvedValue({
      year: 2026,
      writeContext: { ...packingContext, eventId: PICKED_LATER },
      categories: [],
      items: [],
    });
    enqueueOfflineMutation({ kind: 'packing-api-v1', payload: packingWrite });
    expect(await flushOfflineMutations()).toBe(0);
    expect(apiMock.patch).not.toHaveBeenCalled();
    expect(getQueuedOfflineMutations()).toHaveLength(1);
  });

  it('keeps a pre-event entry that now needs an event, with a notice and the later edits behind it', async () => {
    const { eventId: _none, ...annual } = packingContext;
    apiMock.get.mockRejectedValue({
      status: 409,
      code: 'EVENT_REQUIRED',
      message: 'Year 2026 needs an eventId',
      details: { candidates: [{ id: PINNED, name: 'Burn A' }] },
    });
    enqueueOfflineMutation({ kind: 'packing-api-v1', payload: { ...packingWrite, writeContext: annual } });
    enqueueOfflineMutation({ kind: 'packing-api-v1', payload: { ...packingWrite, status: 'have' } });
    expect(await flushOfflineMutations()).toBe(0);
    const [held, behind] = getQueuedOfflineMutations();
    expect(held.notice).toBe(REPLAY_NOTICE.eventRequired);
    expect(behind.notice).toBeUndefined();
    expect(apiMock.get).toHaveBeenCalledWith('/api/member/packing', expect.anything());
    expect(apiMock.patch).not.toHaveBeenCalled();
  });

  it('keeps an archived-event edit with a notice', async () => {
    apiMock.get.mockRejectedValue({ status: 403, code: 'EVENT_READ_ONLY', message: 'Archived' });
    enqueueOfflineMutation({ kind: 'profile-api-v1', payload: profileWrite });
    expect(await flushOfflineMutations()).toBe(0);
    expect(getQueuedOfflineMutations()[0].notice).toBe(REPLAY_NOTICE.eventReadOnly);
  });

  it('clears an old notice when the retry fails for a transient reason', async () => {
    apiMock.get.mockRejectedValueOnce({ status: 403, code: 'EVENT_READ_ONLY', message: 'Archived' });
    enqueueOfflineMutation({ kind: 'profile-api-v1', payload: profileWrite });
    await flushOfflineMutations();
    apiMock.get.mockRejectedValueOnce(new Error('Network request failed'));
    await flushOfflineMutations();
    expect(getQueuedOfflineMutations()[0].notice).toBeUndefined();
  });

  it('keeps the notice when a retry is refused for another account, not the event', async () => {
    const { supabase } = await import('@/lib/supabase');
    apiMock.get.mockRejectedValueOnce({ status: 403, code: 'EVENT_READ_ONLY', message: 'Archived' });
    enqueueOfflineMutation({ kind: 'profile-api-v1', payload: profileWrite });
    await flushOfflineMutations();
    vi.mocked(supabase.auth.getSession).mockResolvedValueOnce({
      data: { session: { user: { id: 'user-2' } } },
      error: null,
    } as never);
    expect(await flushOfflineMutations()).toBe(0);
    expect(getQueuedOfflineMutations()[0].notice).toBe(REPLAY_NOTICE.eventReadOnly);
    expect(apiMock.patch).not.toHaveBeenCalled();
  });
});

describe('legacy entries without a captured year', () => {
  beforeEach(() => {
    apiMock.get.mockResolvedValue({ id: 'user-1', profileBackend: 'legacy', profileWriteVersion: 1 });
  });

  it('keeps a packing-status entry with no year instead of guessing one from createdAt', async () => {
    storage.value = JSON.stringify([
      {
        id: 'old',
        createdAt: '2025-08-01T00:00:00.000Z',
        kind: 'packing-status',
        payload: { userId: 'user-1', itemId: 'i1', status: 'packed' },
      },
    ]);
    expect(await flushOfflineMutations()).toBe(0);
    expect(upsertMock).not.toHaveBeenCalled();
    expect(getQueuedOfflineMutations()[0].notice).toBe(REPLAY_NOTICE.noYear);
  });

  it('writes a packing-status entry to its own captured year', async () => {
    storage.value = JSON.stringify([
      {
        id: 'old',
        createdAt: '2025-08-01T00:00:00.000Z',
        kind: 'packing-status',
        payload: { userId: 'user-1', itemId: 'i1', status: 'packed', year: 2024 },
      },
    ]);
    expect(await flushOfflineMutations()).toBe(1);
    expect(upsertMock).toHaveBeenCalledWith(
      expect.objectContaining({ year: 2024 }),
      expect.anything(),
    );
  });

  it('keeps a profile-update entry with no year before writing anything', async () => {
    const { updateMyProfile } = await import('@/lib/queries/profiles');
    storage.value = JSON.stringify([
      {
        id: 'old',
        createdAt: '2025-08-01T00:00:00.000Z',
        kind: 'profile-update',
        payload: { userId: 'user-1', data: { bio: 'hi' } },
      },
    ]);
    expect(await flushOfflineMutations()).toBe(0);
    expect(updateMyProfile).not.toHaveBeenCalled();
    expect(getQueuedOfflineMutations()[0].notice).toBe(REPLAY_NOTICE.noYear);
  });
});
