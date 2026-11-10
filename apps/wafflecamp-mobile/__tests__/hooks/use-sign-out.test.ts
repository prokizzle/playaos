import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockSignOut, mockGetSession, mockClearSession, mockClear, mockGetState } = vi.hoisted(() => ({
  mockSignOut: vi.fn().mockResolvedValue({ error: null }),
  mockGetSession: vi.fn(),
  mockClearSession: vi.fn(),
  mockClear: vi.fn(),
  mockGetState: vi.fn(),
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      signOut: mockSignOut,
      getSession: mockGetSession,
    },
  },
}));

vi.mock('@/stores/auth-store', () => ({
  useAuthStore: {
    getState: mockGetState,
  },
}));

vi.mock('@/lib/query-client', () => ({
  queryClient: {
    clear: mockClear,
  },
}));

vi.mock('@/lib/logger', () => ({
  logger: {
    captureException: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

vi.mock('@/lib/push-notifications', () => ({
  clearPushToken: vi.fn(),
}));

vi.mock('@/lib/shift-calendar', () => ({
  deleteAllShiftEvents: vi.fn(),
}));

import { signOut } from '@/hooks/use-sign-out';
import { syncStorage } from '@/lib/mmkv-storage';
import { eventScopeStorageKey, useEventScopeStore } from '@/stores/event-scope-store';
import { logger } from '@/lib/logger';
import { clearPushToken } from '@/lib/push-notifications';

beforeEach(() => {
  vi.clearAllMocks();
  mockSignOut.mockReset().mockResolvedValue({ error: null });
  mockGetSession.mockReset().mockResolvedValue({ data: { session: null }, error: null });
  mockGetState.mockReset().mockReturnValue({ clearSession: mockClearSession });
  vi.mocked(clearPushToken).mockReset().mockResolvedValue(undefined);
});

describe('signOut', () => {
  it('calls supabase.auth.signOut', async () => {
    await signOut();
    expect(mockSignOut).toHaveBeenCalled();
  });

  it('clears auth store session', async () => {
    await signOut();
    expect(mockClearSession).toHaveBeenCalled();
  });

  it('clears query client cache', async () => {
    await signOut();
    expect(mockClear).toHaveBeenCalled();
  });

  it('forgets the stored event pick so the next launch starts unscoped (playa-0i3qp.11.43)', async () => {
    const key = eventScopeStorageKey('user-1', 'https://camp.test');
    syncStorage.setItem(key, 'event-1');
    useEventScopeStore.getState().hydrate('user-1', 'https://camp.test');
    expect(useEventScopeStore.getState().selectedEventId).toBe('event-1');

    await signOut();

    expect(useEventScopeStore.getState()).toMatchObject({ selectedEventId: null, ownerUserId: null });
    expect(syncStorage.getItem(key)).toBeNull();
  });

  it('still clears local state when signOut throws (catch path)', async () => {
    const err = new Error('Network error');
    mockSignOut.mockRejectedValueOnce(err);

    await signOut();

    // Should log the exception
    expect(logger.captureException).toHaveBeenCalledWith(err, { context: 'sign-out' });
    // Should still clear session and cache regardless
    expect(mockClearSession).toHaveBeenCalled();
    expect(mockClear).toHaveBeenCalled();
  });

  it('clears push token when a user id is present', async () => {
    mockGetState.mockReturnValue({
      session: { user: { id: 'user-1' } },
      clearSession: mockClearSession,
    });

    await signOut();

    expect(clearPushToken).toHaveBeenCalledWith('user-1');
  });

  it('clears the token before the auth event removes the session', async () => {
    mockGetState.mockReturnValue({
      session: { user: { id: 'user-1' } },
      clearSession: mockClearSession,
    });
    mockSignOut.mockImplementation(async () => {
      mockGetState.mockReturnValue({ clearSession: mockClearSession });
      return { error: null };
    });

    await signOut();

    expect(clearPushToken).toHaveBeenCalledWith('user-1');
    expect(vi.mocked(clearPushToken).mock.invocationCallOrder[0]).toBeLessThan(
      mockSignOut.mock.invocationCallOrder[0],
    );
    expect(mockClearSession).toHaveBeenCalled();
    expect(mockClear).toHaveBeenCalled();
  });

  it('waits for token cleanup while authentication is still available', async () => {
    mockGetState.mockReturnValue({
      session: { user: { id: 'user-1' } },
      clearSession: mockClearSession,
    });
    const cleanup = Promise.withResolvers<void>();
    vi.mocked(clearPushToken).mockReturnValueOnce(cleanup.promise);

    const pendingSignOut = signOut();
    const signOutWasCalled = mockSignOut.mock.calls.length > 0;
    cleanup.resolve();
    await pendingSignOut;

    expect(signOutWasCalled).toBe(false);
    expect(mockSignOut).toHaveBeenCalledOnce();
  });
});

it('handles a returned logout error after SDK credential removal', async () => {
  const error = new Error('Logout endpoint unavailable');
  mockSignOut.mockResolvedValueOnce({ error });
  await signOut();
  expect(logger.captureException).toHaveBeenCalledWith(error, { context: 'sign-out' });
  expect(mockGetSession).toHaveBeenCalledOnce();
  expect(mockClearSession).toHaveBeenCalledOnce();
});

it('does not report successful logout when persisted credentials remain', async () => {
  mockGetSession.mockResolvedValueOnce({ data: { session: { user: { id: 'user-1' } } }, error: null });
  await expect(signOut()).rejects.toThrow('Could not remove the saved session');
  expect(mockClearSession).not.toHaveBeenCalled();
});

it('surfaces SDK storage errors before completing logout', async () => {
  mockGetSession.mockResolvedValueOnce({ data: { session: null }, error: new Error('Keychain unavailable') });
  await expect(signOut()).rejects.toThrow('Keychain unavailable');
  expect(mockClearSession).not.toHaveBeenCalled();
});
