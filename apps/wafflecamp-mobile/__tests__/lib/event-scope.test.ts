import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * playa-0i3qp.11.43: member routes that resolve an event scope (directory, shifts, dues, shelter)
 * answer 409 EVENT_REQUIRED once an org has several published events in the camp year. The app
 * offers the candidates to a picker and then sends the pick as `?eventId=` on those routes.
 */

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), delete: vi.fn() }));
vi.mock('@/lib/api', () => ({ api }));
const auth = vi.hoisted(() => ({
  state: { session: { user: { id: 'user-1' } } } as { session: { user: { id: string } } | null },
}));
vi.mock('@/stores/auth-store', () => ({ useAuthStore: { getState: () => auth.state } }));
vi.mock('@/lib/offline/mutation-context', () => ({
  captureOfflineMutationOwner: () => ({ authUserId: 'user-1' }),
}));
vi.mock('@/lib/offline/mutation-queue', () => ({ enqueueOfflineMutation: vi.fn() }));
vi.mock('@/lib/offline/network', () => ({ getIsOnline: vi.fn().mockResolvedValue(true) }));
vi.mock('@/lib/logger', () => ({
  logger: { warn: vi.fn(), captureException: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock('@/lib/mmkv-storage', () => {
  const stored = new Map<string, string>();
  return {
    syncStorage: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
      removeItem: (key: string) => stored.delete(key),
    },
  };
});
vi.mock('@/stores/toast-store', () => ({
  useToastStore: { getState: () => ({ showToast: vi.fn() }) },
}));

import { eventRequiredCandidates, runEventScoped, withEventId } from '@/lib/event-scope';
import { fetchDirectory, fetchDirectoryMember } from '@/lib/services/directory-requests';
import { createShelter, fetchShelter, removeShelter } from '@/lib/services/shelter';
import { executeSignUpForShift, fetchShifts } from '@/lib/services/shift-requests';
import { cancelShift, signUpForShift } from '@/lib/services/shifts';
import { useEventScopeStore } from '@/stores/event-scope-store';
import { usePayDuesStore } from '@/stores/pay-dues-store';

const EVENT = 'f4dbb9af-361a-419b-9401-93032c4cd668';
const candidates = [
  { id: EVENT, name: 'Burn', slug: 'burn', startDate: '2026-08-30', endDate: '2026-09-07' },
  { id: 'event-2', name: 'Regional', slug: 'regional', startDate: null, endDate: null },
];
const eventRequired = Object.assign(new Error('Year 2026 does not identify one event'), {
  status: 409,
  code: 'EVENT_REQUIRED',
  details: { year: 2026, candidates },
});

function select(eventId: string) {
  useEventScopeStore.getState().selectEvent('user-1', eventId);
}

const notFound = Object.assign(new Error('Event not found'), { status: 404, code: 'NOT_FOUND' });
const bound = { expectedAuthUserId: 'user-1' };

beforeEach(() => {
  auth.state.session = { user: { id: 'user-1' } };
  useEventScopeStore.getState().reset();
  api.get.mockReset().mockResolvedValue({ members: [], total: 0, offset: 0, shifts: [] });
  api.post.mockReset().mockResolvedValue({});
  api.delete.mockReset().mockResolvedValue({});
});

describe('eventRequiredCandidates', () => {
  it('reads the candidates of a 409 EVENT_REQUIRED', () => {
    expect(eventRequiredCandidates(eventRequired)).toEqual([
      { id: EVENT, name: 'Burn', startDate: '2026-08-30', endDate: '2026-09-07' },
      { id: 'event-2', name: 'Regional', startDate: null, endDate: null },
    ]);
  });

  it('is null for any other error', () => {
    expect(eventRequiredCandidates(new Error('network'))).toBeNull();
    expect(eventRequiredCandidates({ ...eventRequired, status: 400 })).toBeNull();
    expect(eventRequiredCandidates({ ...eventRequired, code: 'CONFLICT' })).toBeNull();
  });

  it('offers nothing when the details are malformed', () => {
    expect(eventRequiredCandidates({ ...eventRequired, details: { candidates: [{}] } })).toEqual(
      [],
    );
  });
});

describe('withEventId', () => {
  it('leaves the path alone without an event', () => {
    expect(withEventId('/api/member/shelter', null)).toBe('/api/member/shelter');
  });

  it('adds the event with ? or &', () => {
    expect(withEventId('/api/member/shelter', 'a b')).toBe('/api/member/shelter?eventId=a%20b');
    expect(withEventId('/api/member/shifts?type=x', 'a b')).toBe(
      '/api/member/shifts?type=x&eventId=a%20b',
    );
  });
});

const PICK = { kind: 'write' } as const;
const pinned = (eventId: string | null) => ({ kind: 'pinned', eventId }) as const;

describe('runEventScoped', () => {
  it('offers the candidates to the picker and rethrows', async () => {
    await expect(runEventScoped(() => Promise.reject(eventRequired), pinned(null))).rejects.toBe(
      eventRequired,
    );
    expect(useEventScopeStore.getState().candidates.map((c) => c.id)).toEqual([EVENT, 'event-2']);
  });

  it('opens no picker when the year has no event the member can use', async () => {
    const none = { ...eventRequired, details: { year: 2026, candidates: [] } };
    await expect(runEventScoped(() => Promise.reject(none), pinned(null))).rejects.toBe(none);
    expect(useEventScopeStore.getState().candidates).toEqual([]);
  });

  it('keeps a pick the 409 still offers, and is not retried', async () => {
    select(EVENT);
    const call = vi.fn().mockRejectedValue(eventRequired);
    await expect(runEventScoped(call, pinned(null))).rejects.toBe(eventRequired);
    expect(call).toHaveBeenCalledTimes(1);
    expect(useEventScopeStore.getState()).toMatchObject({ selectedEventId: EVENT, candidates: [] });
  });

  it('drops the pinned pick the server cannot find, and is not retried', async () => {
    select('event-gone');
    const call = vi.fn().mockRejectedValue(notFound);
    await expect(runEventScoped(call, pinned('event-gone'))).rejects.toBe(notFound);
    expect(call).toHaveBeenCalledTimes(1);
    expect(call).toHaveBeenCalledWith({ eventId: 'event-gone', options: bound });
    expect(useEventScopeStore.getState().selectedEventId).toBeNull();
  });

  it('drops the pick on the id-suffixed form PlayaOS sends, but not on a longer message', async () => {
    select(EVENT);
    const suffixed = Object.assign(new Error(`Event not found: ${EVENT}`), { status: 404, code: 'NOT_FOUND' });
    await expect(runEventScoped(() => Promise.reject(suffixed), pinned(EVENT))).rejects.toBe(suffixed);
    expect(useEventScopeStore.getState().selectedEventId).toBeNull();
    select(EVENT);
    const other = Object.assign(new Error('Event not found in this organization'), {
      status: 404,
      code: 'NOT_FOUND',
    });
    await expect(runEventScoped(() => Promise.reject(other), pinned(EVENT))).rejects.toBe(other);
    expect(useEventScopeStore.getState().selectedEventId).toBe(EVENT);
  });

  it('keeps the pick on any other 404', async () => {
    select(EVENT);
    const missing = Object.assign(new Error('Signup not found'), { status: 404, code: 'NOT_FOUND' });
    await expect(runEventScoped(() => Promise.reject(missing), pinned(EVENT))).rejects.toBe(missing);
    expect(useEventScopeStore.getState().selectedEventId).toBe(EVENT);
  });

  it('binds the request to the account that started it', async () => {
    const call = vi.fn().mockResolvedValue('ok');
    await expect(runEventScoped(call, pinned(null))).resolves.toBe('ok');
    expect(call).toHaveBeenCalledWith({ eventId: null, options: bound });
  });

  it('a pinned call that 404s keeps an unrelated pick', async () => {
    select('event-2');
    const call = vi.fn().mockRejectedValue(notFound);
    await expect(runEventScoped(call, pinned('event-gone'))).rejects.toBe(notFound);
    expect(call).toHaveBeenCalledWith({ eventId: 'event-gone', options: bound });
    expect(useEventScopeStore.getState().selectedEventId).toBe('event-2');
  });

  it('a write drops its stale pick but is not resubmitted without the member', async () => {
    select('event-gone');
    const call = vi.fn().mockRejectedValue(notFound);
    await expect(runEventScoped(call, PICK)).rejects.toBe(notFound);
    expect(call).toHaveBeenCalledTimes(1);
    expect(useEventScopeStore.getState().selectedEventId).toBeNull();
  });

  it('a write sends the pick it started with, even if it changes before it fails', async () => {
    select(EVENT);
    const call = vi.fn(async () => {
      select('event-2');
      throw notFound;
    });
    await expect(runEventScoped(call, PICK)).rejects.toBe(notFound);
    expect(call).toHaveBeenCalledWith({ eventId: EVENT, options: bound });
    expect(useEventScopeStore.getState().selectedEventId).toBe('event-2');
  });

  it("a delayed 409 after another account signs in leaves that account's picker alone", async () => {
    let fail: (error: unknown) => void = () => undefined;
    const call = vi.fn(() => new Promise((_resolve, reject) => (fail = reject)));
    const pending = runEventScoped(call, pinned(null));
    auth.state.session = { user: { id: 'user-2' } };
    useEventScopeStore.getState().reset();
    useEventScopeStore.getState().selectEvent('user-2', 'event-2');

    fail(eventRequired);

    await expect(pending).rejects.toBe(eventRequired);
    expect(useEventScopeStore.getState()).toMatchObject({ selectedEventId: 'event-2', candidates: [] });
  });

  it('clears the candidates once an event is picked', async () => {
    await runEventScoped(() => Promise.reject(eventRequired), pinned(null)).catch(() => undefined);
    select(EVENT);
    expect(useEventScopeStore.getState()).toMatchObject({
      selectedEventId: EVENT,
      ownerUserId: 'user-1',
      candidates: [],
    });
  });
});

const lastPath = (mock: typeof api.get) => String(mock.mock.calls.at(-1)?.[0]);

describe('the four scoped member routes', () => {
  // Reads send the event their query key carries; writes send the current pick.
  const calls = [
    ['directory list', (e: string | null) => fetchDirectory('', 0, {}, e), () => lastPath(api.get)],
    [
      'directory member',
      (e: string | null) => fetchDirectoryMember(EVENT, e).catch(() => undefined),
      () => lastPath(api.get),
    ],
    ['shifts', (e: string | null) => fetchShifts('available', '2026-08-01', e), () => lastPath(api.get)],
    ['shelter', (e: string | null) => fetchShelter(e), () => lastPath(api.get)],
    ['shift sign-up', () => signUpForShift('shift-1'), () => lastPath(api.post)],
    ['shift cancel', () => cancelShift('signup-1'), () => lastPath(api.delete)],
    ['shelter create', () => createShelter({} as never), () => lastPath(api.post)],
    ['shelter remove', () => removeShelter('shelter-1'), () => lastPath(api.delete)],
  ] as const;

  it.each(calls)('%s sends no eventId for a single-event org', async (_name, call, path) => {
    await call(null);
    expect(path()).not.toContain('eventId=');
  });

  it.each(calls)('%s sends the picked event', async (_name, call, path) => {
    select(EVENT);
    await call(EVENT);
    expect(path()).toContain(`eventId=${EVENT}`);
  });

  it('a read sends the event it was given, never the current pick', async () => {
    select(EVENT);
    await fetchShelter(null);
    expect(lastPath(api.get)).toBe('/api/member/shelter');
  });

  it('dues tier save sends the picked event', async () => {
    usePayDuesStore.setState({ userId: 'user-1', latestRequestId: 0 });
    select(EVENT);
    usePayDuesStore.getState().changeTier('supporter');
    await vi.waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        `/api/member/dues?eventId=${EVENT}`,
        { tier: 'supporter', expectedUserId: 'user-1' },
        bound,
      ),
    );
  });

  it('a shift write sends only the event it was given, never the current pick', async () => {
    select(EVENT);
    await executeSignUpForShift('shift-1', undefined, null);
    expect(lastPath(api.post)).toBe('/api/member/shifts');
  });

  it('a 409 from a scoped read opens the picker', async () => {
    api.get.mockRejectedValue(eventRequired);
    await expect(fetchShifts('available', '2026-08-01', null)).rejects.toBe(eventRequired);
    expect(useEventScopeStore.getState().candidates).toHaveLength(2);
  });
});
