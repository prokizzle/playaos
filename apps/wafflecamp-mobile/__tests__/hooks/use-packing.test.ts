import { act, renderHook, waitFor } from '@testing-library/react';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  packingQueryOptions,
  usePacking,
  useUpdatePackingStatus,
  useAddCustomPackingItem,
  useDeleteCustomPackingItem,
  useUpdateCustomPackingStatus,
} from '@/hooks/use-packing';
import { api } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';
import {
  fetchPacking,
  createPackingApiWrite,
  executePackingApiWrite,
} from '@/lib/services/packing-requests';
import { supabase } from '@/lib/supabase';
import { getIsOnline } from '@/lib/offline/network';
import { enqueueOfflineMutation } from '@/lib/offline/mutation-queue';
import { updatePackingStatus } from '@/lib/services/packing';
import { useAuthStore } from '@/stores/auth-store';
import { useEventScopeStore } from '@/stores/event-scope-store';
import type { PackingSnapshot } from '@/types/packing';

vi.mock('@/lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));
vi.mock('@/lib/supabase', () => ({
  apiBaseUrl: 'https://api.test',
  supabase: { from: vi.fn(), auth: { getSession: vi.fn() } },
}));
vi.mock('@/lib/offline/network', () => ({ getIsOnline: vi.fn() }));
vi.mock('@/lib/offline/mutation-queue', () => ({ enqueueOfflineMutation: vi.fn() }));
vi.mock('@/stores/auth-store', () => {
  // lib/event-scope reads the session with getState(); mirror whatever the hook mock returns.
  const useAuthStore = vi.fn();
  return {
    useAuthStore: Object.assign(useAuthStore, {
      getState: () => useAuthStore((state: unknown) => state) ?? { session: null },
    }),
  };
});
const showToast = vi.hoisted(() => vi.fn());
vi.mock('@/stores/toast-store', () => ({
  useToastStore: (selector: (s: { showToast: typeof showToast }) => unknown) =>
    selector({ showToast }),
}));

const context = {
  profileId: 'profile-1',
  backend: 'playaos' as const,
  year: 2026,
  writeVersion: 1 as const,
};
const response = {
  year: 2026,
  writeContext: context,
  categories: [{ id: 'Shelter', name: 'Shelter', sortOrder: 1 }],
  items: [
    {
      id: 'base/shelter',
      categoryId: 'Shelter',
      name: 'Tent',
      priority: 'must',
      notes: null,
      sortOrder: 1,
      status: 'need',
      memberNotes: 'Check',
      isCustom: false,
    },
    {
      id: 'personal/item',
      categoryId: 'Shelter',
      name: 'Pillow',
      priority: 'nice',
      sortOrder: 2,
      status: 'have',
      isCustom: true,
    },
  ],
};
let client: QueryClient;
const wrapper = ({ children }: { children: React.ReactNode }) =>
  React.createElement(QueryClientProvider, { client }, children);
beforeEach(() => {
  vi.resetAllMocks();
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  vi.mocked(api.get).mockResolvedValue(response);
  vi.mocked(api.patch).mockResolvedValue({});
  vi.mocked(supabase.auth.getSession).mockResolvedValue({
    data: { session: { user: { id: 'user-1' } } },
    error: null,
  } as never);
  vi.mocked(getIsOnline).mockResolvedValue(true);
  vi.mocked(useAuthStore).mockImplementation((selector) =>
    selector({ session: { user: { id: 'user-1' } } } as never),
  );
});

describe('packing API boundary', () => {
  it('maps opaque items, personal rows, status notes and server year without direct queries', async () => {
    const result = await fetchPacking();
    expect(result.items.map((i) => i.id)).toEqual(['base/shelter']);
    expect(result.items[0].notes).toBeUndefined();
    expect(result.memberStatuses['base/shelter']).toEqual({
      itemId: 'base/shelter',
      status: 'need',
      memberNotes: 'Check',
    });
    expect(result.customItems[0]).toEqual({
      id: 'personal/item',
      name: 'Pillow',
      status: 'have',
      year: 2026,
    });
    expect(result.writeContext).toEqual(context);
    expect(supabase.from).not.toHaveBeenCalled();
  });
  it('isolates API keys and disables absent accounts', () => {
    expect(packingQueryOptions('user-1').queryKey).toEqual([
      'packing',
      'api-v1',
      'user-1',
      'https://api.test',
      null,
    ]);
    // Each event gets its own cache entry, so a list read for one event never serves another.
    expect(packingQueryOptions('user-1', 'event-a').queryKey.at(-1)).toBe('event-a');
    expect(packingQueryOptions(undefined).enabled).toBe(false);
  });
  it('reads through the live hook', async () => {
    const { result } = renderHook(usePacking, { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(api.get).toHaveBeenCalledWith('/api/member/packing', { expectedAuthUserId: 'user-1' });
    expect(result.current.data?.memberStatuses.get('base/shelter')?.status).toBe('need');
  });
  it('propagates errors without storage fallback', async () => {
    vi.mocked(api.get).mockRejectedValue(new Error('offline'));
    await expect(fetchPacking()).rejects.toThrow('offline');
    expect(supabase.from).not.toHaveBeenCalled();
  });
  it('rejects mismatched server year and malformed rows', async () => {
    vi.mocked(api.get).mockResolvedValue({ ...response, year: 2027 });
    await expect(fetchPacking()).rejects.toThrow('year');
    vi.mocked(api.get).mockResolvedValue({ items: [] });
    await expect(fetchPacking()).rejects.toThrow();
  });
  it('allows reads on old hosts but blocks unbound writes', async () => {
    vi.mocked(api.get).mockResolvedValue({ ...response, writeContext: undefined });
    const list = await fetchPacking();
    expect(() => createPackingApiWrite('user-1', list, 'base/shelter', 'have')).toThrow('Refresh');
  });
  it('rejects missing account, foreign item and cache host', async () => {
    const list = await fetchPacking();
    expect(() => createPackingApiWrite('', list, 'base/shelter', 'have')).toThrow('Refresh');
    expect(() => createPackingApiWrite('user-1', list, 'foreign', 'have')).toThrow('Refresh');
    expect(() =>
      createPackingApiWrite('user-1', { ...list, apiBaseUrl: 'other' }, 'base/shelter', 'have'),
    ).toThrow('Refresh');
  });
  it('preflights bound writes and encodes opaque IDs', async () => {
    const write = createPackingApiWrite('user-1', await fetchPacking(), 'base/shelter', 'packed');
    await executePackingApiWrite(write);
    expect(api.patch).toHaveBeenCalledWith('/api/member/packing/base%2Fshelter', {
      status: 'packed',
      isCustom: false,
      writeContext: context,
    });
  });
  it.each(['account', 'host', 'backend', 'profile', 'year', 'metadata'])(
    'retains incompatible %s targets',
    async (reason) => {
      const write = createPackingApiWrite('user-1', await fetchPacking(), 'base/shelter', 'have');
      if (reason === 'account')
        vi.mocked(supabase.auth.getSession).mockResolvedValue({
          data: { session: null },
          error: null,
        } as never);
      if (reason === 'host') write.apiBaseUrl = 'other';
      if (reason === 'backend')
        vi.mocked(api.get).mockResolvedValue({
          ...response,
          writeContext: { ...context, backend: 'legacy' },
        });
      if (reason === 'profile')
        vi.mocked(api.get).mockResolvedValue({
          ...response,
          writeContext: { ...context, profileId: 'other' },
        });
      if (reason === 'year')
        vi.mocked(api.get).mockResolvedValue({
          ...response,
          year: 2027,
          writeContext: { ...context, year: 2027 },
        });
      if (reason === 'metadata')
        vi.mocked(api.get).mockResolvedValue({ ...response, writeContext: undefined });
      await expect(executePackingApiWrite(write)).rejects.toThrow();
      expect(api.patch).not.toHaveBeenCalled();
    },
  );
  it('checks cancellation before and after preflight', async () => {
    const write = createPackingApiWrite('user-1', await fetchPacking(), 'base/shelter', 'have');
    await expect(executePackingApiWrite(write, () => false)).rejects.toThrow('cancelled');
    const current = vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(false);
    await expect(executePackingApiWrite(write, current)).rejects.toThrow('cancelled');
    expect(api.patch).not.toHaveBeenCalled();
  });
  it('queues only new versioned statuses offline, without requests', async () => {
    const write = createPackingApiWrite('user-1', await fetchPacking(), 'base/shelter', 'have');
    vi.mocked(getIsOnline).mockResolvedValue(false);
    expect(await updatePackingStatus(write)).toEqual({ queued: true });
    expect(enqueueOfflineMutation).toHaveBeenCalledWith({ kind: 'packing-api-v1', payload: write });
    expect(api.patch).not.toHaveBeenCalled();
  });
  it('optimistically updates and restores on failed status save', async () => {
    const list = await fetchPacking();
    client.setQueryData(queryKeys.packingApi('user-1', 'https://api.test', null), list);
    vi.mocked(api.patch).mockRejectedValue(new Error('failed'));
    const { result } = renderHook(useUpdatePackingStatus, { wrapper });
    await act(async () => {
      await expect(
        result.current.mutateAsync({ itemId: 'base/shelter', status: 'packed' }),
      ).rejects.toThrow('failed');
    });
    expect(client.getQueryData(queryKeys.packingApi('user-1', 'https://api.test', null))).toEqual(list);
  });
  it('adds personal items using the server category and context', async () => {
    client.setQueryData(queryKeys.packingApi('user-1', 'https://api.test', null), await fetchPacking());
    const { result } = renderHook(useAddCustomPackingItem, { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ name: 'Blanket' });
    });
    expect(api.post).toHaveBeenCalledWith('/api/member/packing', {
      name: 'Blanket',
      categoryId: 'Shelter',
      writeContext: context,
    });
  });
  it('deletes and changes personal items through authenticated guarded API', async () => {
    client.setQueryData(queryKeys.packingApi('user-1', 'https://api.test', null), await fetchPacking());
    const remove = renderHook(useDeleteCustomPackingItem, { wrapper });
    await act(async () => {
      await remove.result.current.mutateAsync({ id: 'personal/item' });
    });
    expect(api.delete).toHaveBeenCalledWith('/api/member/packing/personal%2Fitem', {
      writeContext: context,
    });
    const update = renderHook(useUpdateCustomPackingStatus, { wrapper });
    await act(async () => {
      await update.result.current.mutateAsync({ id: 'personal/item', status: 'packed' });
    });
    expect(api.patch).toHaveBeenCalledWith('/api/member/packing/personal%2Fitem', {
      status: 'packed',
      isCustom: true,
      writeContext: context,
    });
  });
});

it('maps canonical absent priority to the neutral UI category', async () => {
  vi.mocked(api.get).mockResolvedValue({
    ...response,
    items: [{ ...response.items[0], priority: null }],
  });
  expect((await fetchPacking()).items[0].priority).toBe('na');
});

describe('packing mutation recovery', () => {
  const hooks = [
    useUpdatePackingStatus,
    useAddCustomPackingItem,
    useDeleteCustomPackingItem,
    useUpdateCustomPackingStatus,
  ];
  const variables = {
    itemId: 'base/shelter',
    id: 'personal/item',
    status: 'packed',
    name: 'Blanket',
  };
  it.each(hooks)('blocks signed-out edits without storage or API mutations: %s', async (hook) => {
    vi.mocked(useAuthStore).mockImplementation((selector) => selector({ session: null } as never));
    const { result } = renderHook(() => hook(), { wrapper });
    await act(async () => {
      await expect(result.current.mutateAsync(variables)).rejects.toThrow('Not authenticated');
    });
    expect(api.patch).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();
    expect(api.delete).not.toHaveBeenCalled();
  });
  it.each(hooks)('requires a loaded server context before editing: %s', async (hook) => {
    const { result } = renderHook(() => hook(), { wrapper });
    await act(async () => {
      await expect(result.current.mutateAsync(variables)).rejects.toThrow('Refresh');
    });
    expect(api.patch).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();
    expect(api.delete).not.toHaveBeenCalled();
  });
  it('keeps queued status visibly pending without marking server data refreshed', async () => {
    const list = await fetchPacking();
    client.setQueryData(queryKeys.packingApi('user-1', 'https://api.test', null), list);
    vi.mocked(getIsOnline).mockResolvedValue(false);
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(useUpdatePackingStatus, { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ itemId: 'base/shelter', status: 'packed' });
    });
    expect(showToast).toHaveBeenCalledWith('info', 'Saving when back online...');
    expect(invalidate).not.toHaveBeenCalled();
    expect(api.patch).not.toHaveBeenCalled();
  });
  it('refreshes status after an acknowledged online save', async () => {
    client.setQueryData(queryKeys.packingApi('user-1', 'https://api.test', null), await fetchPacking());
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(useUpdatePackingStatus, { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ itemId: 'base/shelter', status: 'packed' });
    });
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: queryKeys.packingApi('user-1', 'https://api.test'),
    });
    expect(api.patch).toHaveBeenCalled();
  });
  it('does not manufacture a category for a personal addition', async () => {
    const list = { ...(await fetchPacking()), categories: [] };
    client.setQueryData(queryKeys.packingApi('user-1', 'https://api.test', null), list);
    const { result } = renderHook(useAddCustomPackingItem, { wrapper });
    await act(async () => {
      await expect(result.current.mutateAsync({ name: 'Blanket' })).rejects.toThrow(
        'No packing categories',
      );
    });
    expect(client.getQueryData(queryKeys.packingApi('user-1', 'https://api.test', null))).toEqual(list);
    expect(api.post).not.toHaveBeenCalled();
  });
  it('restores personal rows after failed deletion or status changes', async () => {
    const list = await fetchPacking();
    list.customItems.push({ id: 'other', name: 'Other', status: 'need', year: 2026 });
    client.setQueryData(queryKeys.packingApi('user-1', 'https://api.test', null), list);
    vi.mocked(api.delete).mockRejectedValue(new Error('failed'));
    vi.mocked(api.patch).mockRejectedValue(new Error('failed'));
    const remove = renderHook(useDeleteCustomPackingItem, { wrapper });
    await act(async () => {
      await expect(remove.result.current.mutateAsync({ id: 'personal/item' })).rejects.toThrow(
        'failed',
      );
    });
    expect(client.getQueryData(queryKeys.packingApi('user-1', 'https://api.test', null))).toEqual(list);
    const update = renderHook(useUpdateCustomPackingStatus, { wrapper });
    await act(async () => {
      await expect(
        update.result.current.mutateAsync({ id: 'personal/item', status: 'packed' }),
      ).rejects.toThrow('failed');
    });
    expect(client.getQueryData(queryKeys.packingApi('user-1', 'https://api.test', null))).toEqual(list);
  });
});

it('preserves member notes while a status edit waits offline', async () => {
  const list = await fetchPacking();
  const key = queryKeys.packingApi('user-1', 'https://api.test', null);
  client.setQueryData(key, list);
  vi.mocked(getIsOnline).mockResolvedValue(false);
  const { result } = renderHook(useUpdatePackingStatus, { wrapper });
  await act(async () => {
    await result.current.mutateAsync({ itemId: 'base/shelter', status: 'packed' });
  });
  const saved = client.getQueryData<typeof list>(key);
  expect(saved?.memberStatuses['base/shelter']).toEqual({
    itemId: 'base/shelter',
    status: 'packed',
    memberNotes: 'Check',
  });
  expect(api.patch).not.toHaveBeenCalled();
});

describe('packing writes capture the event once (playa-0i3qp.11.4.7)', () => {
  const PICKED = 'event-picked';
  const pickedContext = { ...context, eventId: PICKED };
  const pickedKey = queryKeys.packingApi('user-1', 'https://api.test', PICKED);
  afterEach(() => useEventScopeStore.setState({ selectedEventId: null }));

  async function seedPicked() {
    vi.mocked(api.get).mockResolvedValue({ ...response, writeContext: pickedContext });
    client.setQueryData(pickedKey, await fetchPacking(PICKED));
    useEventScopeStore.setState({ selectedEventId: PICKED });
  }

  it('keeps the optimistic row and the request on the event picked at submission', async () => {
    await seedPicked();
    const { result } = renderHook(useUpdateCustomPackingStatus, { wrapper });
    await act(async () => {
      const save = result.current.mutateAsync({ id: 'personal/item', status: 'packed' });
      useEventScopeStore.setState({ selectedEventId: 'event-later' });
      await save;
    });
    expect(api.patch).toHaveBeenCalledWith('/api/member/packing/personal%2Fitem', {
      status: 'packed',
      isCustom: true,
      writeContext: pickedContext,
    });
    const optimistic = client.getQueryData<PackingSnapshot>(pickedKey);
    expect(optimistic?.customItems.find((item) => item.id === 'personal/item')?.status).toBe('packed');
  });

  it('queues a status at once while React Query is offline, for the event picked then', async () => {
    await seedPicked();
    vi.mocked(getIsOnline).mockResolvedValue(false);
    onlineManager.setOnline(false);
    try {
      const { result } = renderHook(useUpdatePackingStatus, { wrapper });
      act(() => {
        result.current.mutate({ itemId: 'base/shelter', status: 'packed' });
        useEventScopeStore.setState({ selectedEventId: 'event-later' });
      });
      // A paused mutation would never reach the queue; waitFor fails instead of hanging the test.
      await waitFor(() =>
        expect(enqueueOfflineMutation).toHaveBeenCalledWith({
          kind: 'packing-api-v1',
          payload: expect.objectContaining({ writeContext: pickedContext }),
        }),
      );
    } finally {
      onlineManager.setOnline(true);
    }
  });
});

describe('an older host with no write context (#2448 review)', () => {
  it("refuses its annual list for a requested event, so it is not cached under that event's key", async () => {
    vi.mocked(api.get).mockResolvedValue({ ...response, writeContext: undefined });
    await expect(fetchPacking('event-1')).rejects.toThrow('does not match the event');
  });
  it('still accepts it unscoped', async () => {
    vi.mocked(api.get).mockResolvedValue({ ...response, writeContext: undefined });
    await expect(fetchPacking(null)).resolves.toMatchObject({ year: 2026 });
  });
});
