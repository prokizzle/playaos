import { dehydrate, hydrate, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/**
 * playa-0i3qp.11.43: scoped query keys carry the event sent as `?eventId=`, so rows cached for one
 * scope are never served under another, whether they were fetched before the pick loaded or
 * restored from the persisted cache.
 */

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  stored: new Map<string, string>(),
  auth: { session: { user: { id: 'user-1' } } },
}));
vi.mock('@/lib/api', () => ({ api: { get: mocks.get, post: vi.fn(), delete: vi.fn() } }));
vi.mock('@/lib/supabase', () => ({ apiBaseUrl: 'https://api.test', supabase: {} }));
vi.mock('@/lib/logger', () => ({
  logger: { warn: vi.fn(), captureException: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock('@/lib/mmkv-storage', () => ({
  syncStorage: {
    getItem: (key: string) => mocks.stored.get(key) ?? null,
    setItem: (key: string, value: string) => mocks.stored.set(key, value),
    removeItem: (key: string) => mocks.stored.delete(key),
  },
}));
vi.mock('@/stores/toast-store', () => ({
  useToastStore: { getState: () => ({ showToast: vi.fn() }) },
}));
vi.mock('react-native-paper', () => {
  const Nothing = () => null;
  return {
    Portal: Nothing,
    Dialog: Object.assign(Nothing, { Title: Nothing, Content: Nothing, Actions: Nothing }),
    Text: Nothing,
    List: { Item: Nothing },
    Button: Nothing,
  };
});
vi.mock('@/stores/auth-store', () => ({
  useAuthStore: Object.assign(
    (selector: (state: typeof mocks.auth) => unknown) => selector(mocks.auth),
    { getState: () => mocks.auth },
  ),
}));

import { EventPickerDialog } from '@/components/member/event-picker-dialog';
import { useShelter } from '@/hooks/use-shelter';
import { queryKeys } from '@/lib/query-keys';
import { eventScopeStorageKey, useEventScopeStore } from '@/stores/event-scope-store';

const rowsFor = (scope: string) => ({ shelters: [{ id: `shelter-${scope}` }], myAssignments: [] });

function wrapperFor(client: QueryClient) {
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

/** Mirrors lib/query-client: a cached row stays fresh, and is served without a refetch, for 5 min. */
function newClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity, staleTime: 5 * 60 * 1000 } },
  });
}

let client: QueryClient;
beforeEach(() => {
  client = newClient();
  mocks.stored.clear();
  useEventScopeStore.getState().reset();
  mocks.get.mockReset().mockImplementation(async (path: string) => {
    const eventId = new URL(path, 'https://api.test').searchParams.get('eventId');
    return rowsFor(eventId ?? 'unscoped');
  });
});
afterEach(() => client.clear());

it('a read that ran before the stored pick loaded is not served under that pick', async () => {
  mocks.stored.set(eventScopeStorageKey('user-1', 'https://api.test'), 'event-a');
  const { result } = renderHook(() => useShelter(), { wrapper: wrapperFor(client) });
  await waitFor(() => expect(result.current.data).toEqual(rowsFor('unscoped')));

  act(() => useEventScopeStore.getState().hydrate('user-1', 'https://api.test'));

  // The unscoped rows stay under the unscoped key; the pick's key starts empty and fetches.
  expect(result.current.data).toBeUndefined();
  await waitFor(() => expect(result.current.data).toEqual(rowsFor('event-a')));
  expect(mocks.get).toHaveBeenLastCalledWith('/api/member/shelter?eventId=event-a', {
    expectedAuthUserId: 'user-1',
  });
});

it("a cache restored with event A's rows does not serve them once event B is picked", async () => {
  const before = newClient();
  before.setQueryData(queryKeys.shelter('user-1', 'event-a'), rowsFor('event-a'));
  hydrate(client, dehydrate(before));
  before.clear();
  useEventScopeStore.getState().selectEvent('user-1', 'event-b');

  const { result } = renderHook(() => useShelter(), { wrapper: wrapperFor(client) });

  expect(result.current.data).toBeUndefined();
  await waitFor(() => expect(result.current.data).toEqual(rowsFor('event-b')));
  expect(mocks.get).toHaveBeenCalledTimes(1);
  expect(mocks.get).toHaveBeenCalledWith('/api/member/shelter?eventId=event-b', {
    expectedAuthUserId: 'user-1',
  });
});

it("serves event A's restored rows only under event A", () => {
  const before = newClient();
  before.setQueryData(queryKeys.shelter('user-1', 'event-a'), rowsFor('event-a'));
  hydrate(client, dehydrate(before));
  before.clear();
  useEventScopeStore.getState().selectEvent('user-1', 'event-a');

  const { result } = renderHook(() => useShelter(), { wrapper: wrapperFor(client) });

  expect(result.current.data).toEqual(rowsFor('event-a'));
});

it("a dropped stale pick does not bring back the server's earlier unscoped rows", async () => {
  // Fresh rows from when the server picked the event itself (say, while the camp had one event).
  client.setQueryData(queryKeys.shelter('user-1', null), rowsFor('earlier-unscoped'));
  useEventScopeStore.getState().selectEvent('user-1', 'event-gone');
  mocks.get.mockImplementation(async (path: string) => {
    if (path.includes('eventId=event-gone')) {
      throw Object.assign(new Error('Event not found'), { status: 404, code: 'NOT_FOUND' });
    }
    return rowsFor('unscoped-now');
  });
  const seen: unknown[] = [];
  const { result } = renderHook(
    () => {
      const query = useShelter();
      seen.push(query.data);
      return query;
    },
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>
          <EventPickerDialog />
          {children}
        </QueryClientProvider>
      ),
    },
  );

  await waitFor(() => expect(result.current.data).toEqual(rowsFor('unscoped-now')));
  expect(useEventScopeStore.getState().selectedEventId).toBeNull();
  expect(seen).not.toContainEqual(rowsFor('earlier-unscoped'));
});
