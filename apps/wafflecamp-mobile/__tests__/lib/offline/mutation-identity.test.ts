import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  stored: null as string | null,
  apiUrl: 'https://api.example.com', authUrl: 'https://auth.example.com',
  getIsOnline: vi.fn(),
  storeUser: 'account-a' as string | null,
  sdkUser: 'account-a' as string | null,
  refreshUser: 'account-a' as string | null,
  fetch: vi.fn(), signOut: vi.fn(), refreshSession: vi.fn(), getSession: vi.fn(),
}));
vi.mock('@/lib/mmkv-storage', () => ({ syncStorage: {
  getItem: () => state.stored,
  setItem: (_key: string, value: string) => { state.stored = value; },
  removeItem: () => { state.stored = null; },
} }));
vi.mock('@/stores/auth-store', () => ({ useAuthStore: { getState: () => ({
  session: state.storeUser ? { user: { id: state.storeUser } } : null,
}) } }));
vi.mock('@/lib/supabase', () => ({
  get apiBaseUrl() { return state.apiUrl; }, get supabaseUrl() { return state.authUrl; },
  supabase: { auth: {
    getSession: state.getSession,
    refreshSession: state.refreshSession, signOut: state.signOut,
  } },
}));
vi.mock('@/lib/offline/network', () => ({ getIsOnline: state.getIsOnline }));
vi.mock('@/lib/logger', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), captureException: vi.fn() } }));
vi.mock('@/lib/queries/profiles', () => ({ updateMyProfile: vi.fn(), upsertMyCampYear: vi.fn() }));

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

beforeEach(() => {
  vi.resetModules();
  state.stored = null;
  state.apiUrl = 'https://api.example.com';
  state.authUrl = 'https://auth.example.com';
  state.getIsOnline.mockReset().mockResolvedValue(false);
  state.storeUser = 'account-a';
  state.sdkUser = 'account-a';
  state.refreshUser = 'account-a';
  state.signOut.mockReset().mockResolvedValue({ error: null });
  state.getSession.mockReset().mockImplementation(async () => ({ data: { session: state.sdkUser ? { user: { id: state.sdkUser }, access_token: `token-${state.sdkUser}` } : null }, error: null }));
  state.refreshSession.mockReset().mockImplementation(async () => ({
    data: { session: { user: { id: state.refreshUser }, access_token: `token-${state.refreshUser}` } }, error: null,
  }));
  state.fetch.mockReset().mockImplementation(async (_url: string, options?: RequestInit) => {
    if (!options?.method || options.method === 'GET') return response({ id: state.sdkUser, profileBackend: 'legacy' });
    return response({ success: true });
  });
  vi.stubGlobal('fetch', state.fetch);
});
afterEach(() => vi.unstubAllGlobals());

it.each(['bike-rental-request-v1', 'shift-signup-v1', 'shift-cancel-v1'] as const)('does not replay %s as another account after a cold module restart', async (kind) => {
  const queue = await import('@/lib/offline/mutation-queue');
  const payload = kind === 'bike-rental-request-v1' ? { bikeTypeId: 'bike-a' } : kind === 'shift-signup-v1' ? { shiftId: 'shift-a' } : { signupId: 'signup-a' };
  queue.enqueueOfflineMutation({ kind, payload });
  const original = state.stored;
  state.storeUser = 'account-b';
  state.sdkUser = 'account-b';
  vi.resetModules();
  const restarted = await import('@/lib/offline/mutation-queue');
  expect(await restarted.flushOfflineMutations()).toBe(0);
  expect(state.fetch).not.toHaveBeenCalled();
  expect(state.stored).toBe(original);
});

it('retains an old unowned entry without assigning it to the current login', async () => {
  state.stored = JSON.stringify([{ id: 'old', kind: 'bike-rental-request', createdAt: '2025-01-01', payload: { bikeTypeId: 'old-bike' } }]);
  const original = state.stored;
  const queue = await import('@/lib/offline/mutation-queue');
  expect(await queue.flushOfflineMutations()).toBe(0);
  expect(state.fetch).not.toHaveBeenCalled();
  expect(state.stored).toBe(original);
});

it('does not send a queued action with another account token during a 401 refresh', async () => {
  const queue = await import('@/lib/offline/mutation-queue');
  queue.enqueueOfflineMutation({ kind: 'bike-rental-request-v1', payload: { bikeTypeId: 'bike-a' } });
  state.refreshUser = 'account-b';
  state.fetch.mockImplementation(async (_url: string, options?: RequestInit) => {
    if (!options?.method || options.method === 'GET') return response({ id: 'account-a', profileBackend: 'legacy' });
    return new Headers(options.headers).get('Authorization') === 'Bearer token-account-a' ? response({ error: 'expired' }, 401) : response({ success: true });
  });
  expect(await queue.flushOfflineMutations()).toBe(0);
  expect(state.fetch.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(1);
  expect(state.signOut).not.toHaveBeenCalled();
  expect(queue.getQueuedOfflineMutations()).toHaveLength(1);
});

it('replays the initiating account request normally after restart', async () => {
  const queue = await import('@/lib/offline/mutation-queue');
  queue.enqueueOfflineMutation({ kind: 'bike-rental-request-v1', payload: { bikeTypeId: 'bike-a' } });
  vi.resetModules();
  const restarted = await import('@/lib/offline/mutation-queue');
  expect(await restarted.flushOfflineMutations()).toBe(1);
  expect(state.stored).toBeNull();
  const post = state.fetch.mock.calls.find(([, options]) => options?.method === 'POST');
  expect(new Headers(post?.[1]?.headers).get('Authorization')).toBe('Bearer token-account-a');
});

it.each(['apiUrl', 'authUrl'] as const)('retains pending work after a cold-start %s change', async (field) => {
  const queue = await import('@/lib/offline/mutation-queue');
  queue.enqueueOfflineMutation({ kind: 'bike-rental-request-v1', payload: { bikeTypeId: 'bike-a' } });
  const original = state.stored;
  state[field] = 'https://replacement.example.com';
  vi.resetModules();
  const restarted = await import('@/lib/offline/mutation-queue');
  expect(await restarted.flushOfflineMutations()).toBe(0);
  expect(state.fetch).not.toHaveBeenCalled();
  expect(state.stored).toBe(original);
});

it.each([false, true])('does not retarget an action when the account changes during connectivity lookup (online=%s)', async (online) => {
  const connectivity = Promise.withResolvers<boolean>();
  state.getIsOnline.mockReturnValueOnce(connectivity.promise);
  const { requestBikeRental } = await import('@/lib/services/bikes');
  const pending = requestBikeRental('bike-a');
  state.sdkUser = 'account-b';
  state.storeUser = 'account-b';
  connectivity.resolve(online);
  await expect(pending).rejects.toThrow(/account|pending request/);
  expect(state.stored).toBeNull();
  expect(state.fetch).not.toHaveBeenCalled();
  expect(state.signOut).not.toHaveBeenCalled();
});

it('does not dispatch after the account changes during profile preflight', async () => {
  const queue = await import('@/lib/offline/mutation-queue');
  queue.enqueueOfflineMutation({ kind: 'shift-signup-v1', payload: { shiftId: 'shift-a' } });
  state.fetch.mockImplementation(async () => {
    state.sdkUser = 'account-b';
    return response({ id: 'account-a', profileBackend: 'legacy' });
  });
  expect(await queue.flushOfflineMutations()).toBe(0);
  expect(state.fetch).toHaveBeenCalledOnce();
  expect(queue.getQueuedOfflineMutations()).toHaveLength(1);
});

it('still retries with the initiating account after a valid token refresh', async () => {
  const queue = await import('@/lib/offline/mutation-queue');
  queue.enqueueOfflineMutation({ kind: 'bike-rental-request-v1', payload: { bikeTypeId: 'bike-a' } });
  state.fetch.mockResolvedValueOnce(response({ id: 'account-a', profileBackend: 'legacy' }))
    .mockResolvedValueOnce(response({ error: 'expired' }, 401))
    .mockResolvedValueOnce(response({ success: true }));
  expect(await queue.flushOfflineMutations()).toBe(1);
  const writes = state.fetch.mock.calls.filter(([, options]) => options?.method === 'POST');
  expect(writes).toHaveLength(2);
  expect(writes.every(([, options]) => new Headers(options.headers).get('Authorization') === 'Bearer token-account-a')).toBe(true);
});

it('persists ownership without storing bearer credentials', async () => {
  const queue = await import('@/lib/offline/mutation-queue');
  queue.enqueueOfflineMutation({ kind: 'bike-rental-request-v1', payload: { bikeTypeId: 'bike-a' } });
  expect(queue.getQueuedOfflineMutations()[0]?.owner).toEqual({
    authUserId: 'account-a', apiBaseUrl: 'https://api.example.com', supabaseUrl: 'https://auth.example.com',
  });
  expect(state.stored).not.toContain('token-account-a');
});

it('does not dispatch work cleared while credential restoration is pending', async () => {
  const queue = await import('@/lib/offline/mutation-queue');
  queue.enqueueOfflineMutation({ kind: 'bike-rental-request-v1', payload: { bikeTypeId: 'bike-a' } });
  const credentials = Promise.withResolvers<unknown>();
  state.getSession.mockResolvedValueOnce({ data: { session: { user: { id: 'account-a' }, access_token: 'token-account-a' } }, error: null })
    .mockReturnValueOnce(credentials.promise);
  const replay = queue.flushOfflineMutations();
  await vi.waitFor(() => expect(state.getSession).toHaveBeenCalledTimes(2));
  queue.clearOfflineMutations();
  credentials.resolve({ data: { session: { user: { id: 'account-a' }, access_token: 'token-account-a' } }, error: null });
  expect(await replay).toBe(0);
  expect(state.fetch).not.toHaveBeenCalled();
  expect(state.stored).toBeNull();
});

it('does not retry or acknowledge replacement work after a cancelled request receives 401', async () => {
  const queue = await import('@/lib/offline/mutation-queue');
  queue.enqueueOfflineMutation({ kind: 'bike-rental-request-v1', payload: { bikeTypeId: 'bike-a' } });
  state.fetch.mockResolvedValueOnce(response({ id: 'account-a', profileBackend: 'legacy' }))
    .mockImplementationOnce(async () => {
      queue.clearOfflineMutations();
      state.storeUser = 'account-b'; state.sdkUser = 'account-b';
      queue.enqueueOfflineMutation({ kind: 'bike-rental-request-v1', payload: { bikeTypeId: 'bike-b' } });
      return response({ error: 'expired' }, 401);
    });
  expect(await queue.flushOfflineMutations()).toBe(0);
  expect(state.refreshSession).not.toHaveBeenCalled();
  expect(state.signOut).not.toHaveBeenCalled();
  expect(queue.getQueuedOfflineMutations()[0]?.payload).toEqual({ bikeTypeId: 'bike-b' });
  expect(state.fetch).toHaveBeenCalledTimes(2);
});

it('retains an edit when the server resolves a different profile', async () => {
  const queue = await import('@/lib/offline/mutation-queue');
  queue.enqueueOfflineMutation({ kind: 'bike-rental-request-v1', payload: { bikeTypeId: 'bike-a' } });
  const original = state.stored;
  state.fetch.mockResolvedValueOnce(response({ id: 'other-profile', profileBackend: 'legacy' }));
  expect(await queue.flushOfflineMutations()).toBe(0);
  expect(state.fetch).toHaveBeenCalledOnce();
  expect(state.stored).toBe(original);
});

it('surfaces genuine SDK failures while retaining the pending edit', async () => {
  const queue = await import('@/lib/offline/mutation-queue');
  const { logger } = await import('@/lib/logger');
  vi.mocked(logger.captureException).mockClear();
  queue.enqueueOfflineMutation({ kind: 'bike-rental-request-v1', payload: { bikeTypeId: 'bike-a' } });
  const failure = new Error('Keychain could not be read');
  state.getSession.mockResolvedValueOnce({ data: { session: null }, error: failure });
  expect(await queue.flushOfflineMutations()).toBe(0);
  expect(state.fetch).not.toHaveBeenCalled();
  expect(queue.getQueuedOfflineMutations()).toHaveLength(1);
  expect(logger.captureException).toHaveBeenCalledWith(failure, expect.objectContaining({ context: 'offline-mutation-flush' }));
});

it('does not create unowned work before the initiating account is loaded', async () => {
  state.storeUser = null;
  const queue = await import('@/lib/offline/mutation-queue');
  expect(() => queue.enqueueOfflineMutation({ kind: 'bike-rental-request-v1', payload: { bikeTypeId: 'bike-a' } })).toThrow();
  expect(state.stored).toBeNull();
  expect(state.fetch).not.toHaveBeenCalled();
});


it('retains a malformed versioned entry without inferring an owner', async () => {
  state.stored = JSON.stringify([{ id: 'missing-owner', kind: 'bike-rental-request-v1', createdAt: '2025-01-01', payload: { bikeTypeId: 'bike-a' } }]);
  const original = state.stored;
  const queue = await import('@/lib/offline/mutation-queue');
  expect(await queue.flushOfflineMutations()).toBe(0);
  expect(state.fetch).not.toHaveBeenCalled();
  expect(state.stored).toBe(original);
});

// playa-0i3qp.11.43: a queued shift write keeps the event picked when the member acted.
it.each([
  ['signUpForShift', 'shift-a'],
  ['cancelShift', 'signup-a'],
] as const)('replays %s with the event picked at enqueue, not the current pick', async (action, id) => {
  const store = await import('@/stores/event-scope-store');
  const shifts = await import('@/lib/services/shifts');
  const queue = await import('@/lib/offline/mutation-queue');
  store.useEventScopeStore.getState().selectEvent('account-a', 'event-1');
  await expect(shifts[action](id)).resolves.toEqual({ queued: true });
  store.useEventScopeStore.getState().selectEvent('account-a', 'event-2');
  state.getIsOnline.mockResolvedValue(true);

  expect(await queue.flushOfflineMutations()).toBe(1);

  const writes = state.fetch.mock.calls.filter(([, options]) => options?.method && options.method !== 'GET');
  expect(writes).toHaveLength(1);
  expect(String(writes[0][0])).toContain('eventId=event-1');
  expect(String(writes[0][0])).not.toContain('event-2');
});

it('replays a shift write queued before events were picked without an eventId', async () => {
  const store = await import('@/stores/event-scope-store');
  const queue = await import('@/lib/offline/mutation-queue');
  queue.enqueueOfflineMutation({ kind: 'shift-signup-v1', payload: { shiftId: 'shift-a' } });
  store.useEventScopeStore.getState().selectEvent('account-a', 'event-2');
  state.getIsOnline.mockResolvedValue(true);

  expect(await queue.flushOfflineMutations()).toBe(1);

  const writes = state.fetch.mock.calls.filter(([, options]) => options?.method === 'POST');
  expect(String(writes[0][0])).not.toContain('eventId=');
});
