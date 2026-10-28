import { dehydrate, hydrate, QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { queryPersister } from '@/lib/query-client';
import { api } from '@/lib/api';
import { fetchPacking, createPackingApiWrite } from '@/lib/services/packing-requests';
import { packingQueryOptions } from '@/hooks/use-packing';
const storage = vi.hoisted(() => new Map<string, string>());
vi.mock('@/lib/mmkv-storage', () => ({
  syncStorage: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  },
}));
vi.mock('@/lib/api', () => ({
  ApiError: class extends Error {},
  isValidationStatus: () => false,
  api: { get: vi.fn() },
}));
vi.mock('@/lib/supabase', () => ({ apiBaseUrl: 'https://api.test', supabase: {} }));
vi.mock('@/lib/logger', () => ({ logger: { captureException: vi.fn() } }));
const context = { profileId: 'profile', backend: 'legacy', year: 2026, writeVersion: 1 };
beforeEach(() => {
  vi.useFakeTimers();
  storage.clear();
  vi.mocked(api.get).mockResolvedValue({
    year: 2026,
    writeContext: context,
    categories: [],
    items: [
      {
        id: 'item',
        categoryId: 'category',
        name: 'Tent',
        priority: 'must',
        sortOrder: 0,
        status: 'need',
        isCustom: false,
      },
    ],
  });
});
it('roundtrips actual persistence and retains binding without persisting a Map', async () => {
  const original = new QueryClient();
  const opts = packingQueryOptions('user');
  original.setQueryData(opts.queryKey, await fetchPacking());
  queryPersister.persistClient({
    timestamp: Date.now(),
    buster: '',
    clientState: dehydrate(original),
  });
  await vi.advanceTimersByTimeAsync(1000);
  expect(storage.size).toBe(1);
  const persisted = await queryPersister.restoreClient();
  expect(persisted).toBeDefined();
  const restored = new QueryClient();
  hydrate(restored, persisted!.clientState);
  const list = restored.getQueryData<Awaited<ReturnType<typeof fetchPacking>>>(opts.queryKey);
  expect(list?.memberStatuses.item.status).toBe('need');
  expect(createPackingApiWrite('user', list!, 'item', 'packed').writeContext).toEqual(context);
  expect(restored.getQueryData(packingQueryOptions('other').queryKey)).toBeUndefined();
  expect(restored.getQueryData(['packing', 'user'])).toBeUndefined();
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});
