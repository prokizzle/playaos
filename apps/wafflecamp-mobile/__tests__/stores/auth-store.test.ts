import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { Session, User } from '@supabase/supabase-js';

const mockMaybeSingle = vi.fn();
const mockEq = vi.fn((_column: string, _value: string) => ({ maybeSingle: mockMaybeSingle }));
const mockSelect = vi.fn((_columns: string) => ({ eq: mockEq }));
const mockFrom = vi.fn((_table: string) => ({ select: mockSelect }));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => mockFrom(table),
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

vi.mock('@/lib/sentry', () => ({
  Sentry: { setUser: vi.fn() },
}));

import { useAuthStore } from '@/stores/auth-store';
import { Sentry } from '@/lib/sentry';

interface TestUser extends Partial<User> {
  id: string;
}

function makeTestUser(overrides: TestUser): User {
  return {
    aud: 'authenticated',
    created_at: '2026-01-01T00:00:00.000Z',
    app_metadata: {},
    user_metadata: {},
    ...overrides,
  };
}

function makeTestSession(userOverrides: TestUser, role?: string): Session {
  return {
    access_token: role
      ? `header.${btoa(JSON.stringify({ user_role: role }))}.signature`
      : `access-${userOverrides.id}`,
    refresh_token: `refresh-${userOverrides.id}`,
    expires_in: 3600,
    token_type: 'bearer',
    user: makeTestUser(userOverrides),
  };
}

describe('auth-store', () => {
  beforeEach(() => {
    useAuthStore.getState().reset();
    vi.clearAllMocks();
    mockMaybeSingle.mockReset().mockResolvedValue({ data: { role: 'member' }, error: null });
  });

  it('starts with default state', () => {
    const state = useAuthStore.getState();
    expect(state.session).toBeNull();
    expect(state.role).toBe('unknown');
    expect(state.isLoading).toBe(true);
  });

  it('resolves the server profile rather than trusting app metadata', async () => {
    const mockSession = makeTestSession({
      id: '123',
      email: 'test@example.com',
      app_metadata: { role: 'admin' },
      user_metadata: {},
    });
    useAuthStore.getState().setSession(mockSession);

    expect(useAuthStore.getState().role).toBe('unknown');
    await vi.waitFor(() => expect(useAuthStore.getState().isLoading).toBe(false));
    const state = useAuthStore.getState();
    expect(state.session).toBe(mockSession);
    expect(state.role).toBe('member');
    expect(state.isLoading).toBe(false);
  });

  it('accepts an admin role resolved by the server profile', async () => {
    mockMaybeSingle.mockResolvedValueOnce({ data: { role: 'admin' }, error: null });
    const mockSession = makeTestSession({
      id: '456',
      app_metadata: { role: 'admin' },
      user_metadata: {},
    });
    useAuthStore.getState().setSession(mockSession);
    await vi.waitFor(() => expect(useAuthStore.getState().role).toBe('admin'));
  });

  it('does not authorize a user-writable metadata role', async () => {
    const mockSession = makeTestSession({
      id: '789',
      app_metadata: {},
      user_metadata: { role: 'admin' },
    });
    useAuthStore.getState().setSession(mockSession);
    expect(useAuthStore.getState().role).toBe('unknown');
    await vi.waitFor(() => expect(useAuthStore.getState().isLoading).toBe(false));
    expect(useAuthStore.getState().role).toBe('member');
    expect(mockFrom).toHaveBeenCalledWith('profiles');
  });

  it('clearSession resets auth state', () => {
    const mockSession = makeTestSession({
      id: '123',
      app_metadata: { role: 'member' },
      user_metadata: {},
    });
    useAuthStore.getState().setSession(mockSession);
    useAuthStore.setState({ roleError: true });
    useAuthStore.getState().clearSession();

    const state = useAuthStore.getState();
    expect(state.session).toBeNull();
    expect(state.role).toBe('unknown');
    expect(state.isLoading).toBe(false);
    expect(state.roleError).toBe(false);
  });

  it('reset returns to initial state', () => {
    useAuthStore
      .getState()
      .setSession(makeTestSession({ id: '1', app_metadata: { role: 'admin' } }));
    useAuthStore.getState().reset();

    const state = useAuthStore.getState();
    expect(state.session).toBeNull();
    expect(state.role).toBe('unknown');
    expect(state.isLoading).toBe(true);
  });

  it('setSession with null clears session', () => {
    useAuthStore
      .getState()
      .setSession(makeTestSession({ id: '1', app_metadata: { role: 'member' } }));
    useAuthStore.getState().setSession(null);

    const state = useAuthStore.getState();
    expect(state.session).toBeNull();
    expect(state.role).toBe('unknown');
    expect(state.isLoading).toBe(false);
  });

  it('setLoading updates loading state', () => {
    useAuthStore.getState().setLoading(false);
    expect(useAuthStore.getState().isLoading).toBe(false);
    useAuthStore.getState().setLoading(true);
    expect(useAuthStore.getState().isLoading).toBe(true);
  });

  it('setSession with null clears Sentry user', () => {
    useAuthStore
      .getState()
      .setSession(makeTestSession({ id: '1', app_metadata: { role: 'member' } }));
    useAuthStore.getState().setSession(null);
    expect(Sentry.setUser).toHaveBeenCalledWith(null);
  });

  it('sets only a pseudonymous Sentry user id', () => {
    useAuthStore.getState().setSession(
      makeTestSession({
        id: 'u1',
        email: 'u@test.com',
        app_metadata: { role: 'member' },
      }),
    );
    expect(Sentry.setUser).toHaveBeenCalledWith({ id: 'u1' });
  });

  it('clearSession clears Sentry user', () => {
    useAuthStore.getState().clearSession();
    expect(Sentry.setUser).toHaveBeenCalledWith(null);
  });

  describe('cached role reuse', () => {
    it('uses cached role when same user re-authenticates without metadata', async () => {
      // Only a resolved server role populates this cache.
      useAuthStore.getState().setSession(
        makeTestSession({
          id: 'cached-user',
          email: 'c@test.com',
          app_metadata: { role: 'member' },
          user_metadata: {},
        }),
      );
      await vi.waitFor(() => expect(useAuthStore.getState().role).toBe('member'));

      // Now set session without metadata — should use cached role
      useAuthStore.getState().setSession(
        makeTestSession({
          id: 'cached-user',
          email: 'c@test.com',
          app_metadata: {},
          user_metadata: {},
        }),
      );
      expect(useAuthStore.getState().role).toBe('member');
      expect(useAuthStore.getState().isLoading).toBe(false);
      expect(mockFrom).toHaveBeenCalledTimes(1);
    });
  });

  describe('profile fallback', () => {
    it('fails closed when metadata claims admin and the profile cannot be loaded', async () => {
      mockMaybeSingle.mockResolvedValueOnce({ data: null, error: new Error('Offline') });
      useAuthStore.getState().setSession(
        makeTestSession({ id: 'untrusted', user_metadata: { role: 'admin' } }),
      );
      await vi.waitFor(() => expect(useAuthStore.getState().roleError).toBe(true));
      expect(useAuthStore.getState().role).toBe('unknown');
    });

    it.each(['member', 'admin', 'applicant', 'super_admin'])(
      'uses the server-issued user_role claim %s rather than metadata',
      (role) => {
        useAuthStore.getState().setSession(
          makeTestSession({ id: 'claim-user', user_metadata: { role: 'admin' } }, role),
        );
        expect(useAuthStore.getState().role).toBe(role === 'super_admin' ? 'admin' : role);
        expect(mockFrom).not.toHaveBeenCalled();
      },
    );

    it.each([null, { role: 'admin' }, ['admin'], 1, 'owner'])(
      'does not trust a malformed role claim %j',
      async (role) => {
        const session = makeTestSession({ id: 'bad-claim', user_metadata: { role: 'admin' } });
        session.access_token = `header.${btoa(JSON.stringify({ user_role: role }))}.signature`;
        useAuthStore.getState().setSession(session);
        await vi.waitFor(() => expect(useAuthStore.getState().isLoading).toBe(false));
        expect(useAuthStore.getState().role).toBe('member');
        expect(mockFrom).toHaveBeenCalledOnce();
      },
    );

    it('falls back safely when the token payload is malformed', async () => {
      const session = makeTestSession({ id: 'bad-token', user_metadata: { role: 'admin' } });
      session.access_token = 'header.%%%.signature';
      useAuthStore.getState().setSession(session);
      await vi.waitFor(() => expect(useAuthStore.getState().isLoading).toBe(false));
      expect(useAuthStore.getState().role).toBe('member');
    });

    it('ignores an older lookup after the same user receives a new role claim', async () => {
      const lookup = Promise.withResolvers<{ data: { role: string }; error: null }>();
      mockMaybeSingle.mockReturnValueOnce(lookup.promise);
      useAuthStore.getState().setSession(makeTestSession({ id: 'same-user' }));
      useAuthStore.getState().setSession(makeTestSession({ id: 'same-user' }, 'admin'));
      lookup.resolve({ data: { role: 'member' }, error: null });
      await lookup.promise;
      expect(useAuthStore.getState().role).toBe('admin');
    });

    it('falls back to profiles table when no metadata and no cache', async () => {
      mockMaybeSingle.mockResolvedValueOnce({ data: { role: 'member' }, error: null });

      useAuthStore.getState().setSession(
        makeTestSession({
          id: 'new-user',
          email: 'new@test.com',
          app_metadata: {},
          user_metadata: {},
        }),
      );

      // Should have started loading and queried profiles
      expect(mockFrom).toHaveBeenCalledWith('profiles');
      expect(mockSelect).toHaveBeenCalledWith('role');

      // Wait for the async profile query to complete
      await vi.waitFor(() => {
        expect(useAuthStore.getState().role).toBe('member');
      });
      expect(useAuthStore.getState().isLoading).toBe(false);
      expect(useAuthStore.getState().roleError).toBe(false);
    });

    it('sets roleError true when profile query returns an error', async () => {
      mockMaybeSingle.mockResolvedValueOnce({
        data: null,
        error: new Error('DB error'),
      });

      useAuthStore.getState().setSession(
        makeTestSession({
          id: 'err-user',
          email: 'err@test.com',
          app_metadata: {},
          user_metadata: {},
        }),
      );

      await vi.waitFor(() => {
        expect(useAuthStore.getState().roleError).toBe(true);
      });
      expect(useAuthStore.getState().role).toBe('unknown');
      expect(useAuthStore.getState().isLoading).toBe(false);
    });

    it('sets roleError true when profile query promise rejects', async () => {
      mockMaybeSingle.mockRejectedValueOnce(new Error('Network error'));

      useAuthStore.getState().setSession(
        makeTestSession({
          id: 'reject-user',
          email: 'rej@test.com',
          app_metadata: {},
          user_metadata: {},
        }),
      );

      await vi.waitFor(() => {
        expect(useAuthStore.getState().roleError).toBe(true);
      });
      expect(useAuthStore.getState().role).toBe('unknown');
      expect(useAuthStore.getState().isLoading).toBe(false);
    });

    it('sets unknown role when profile has no role field', async () => {
      mockMaybeSingle.mockResolvedValueOnce({ data: { role: null }, error: null });

      useAuthStore.getState().setSession(
        makeTestSession({
          id: 'null-role-user',
          email: 'nr@test.com',
          app_metadata: {},
          user_metadata: {},
        }),
      );

      await vi.waitFor(() => {
        expect(useAuthStore.getState().isLoading).toBe(false);
      });
      expect(useAuthStore.getState().role).toBe('unknown');
    });

    it('ignores a pending profile lookup when the user signs out before it resolves', async () => {
      let resolveProfile!: (value: { data: { role: string }; error: null }) => void;
      mockMaybeSingle.mockReturnValueOnce(
        new Promise((resolve) => {
          resolveProfile = resolve;
        }),
      );

      useAuthStore.getState().setSession(
        makeTestSession({
          id: 'slow-user',
          email: 'slow@test.com',
          app_metadata: {},
          user_metadata: {},
        }),
      );

      useAuthStore.getState().setSession(null);
      resolveProfile({ data: { role: 'member' }, error: null });

      await vi.waitFor(() => {
        expect(useAuthStore.getState().isLoading).toBe(false);
      });

      expect(useAuthStore.getState().session).toBeNull();
      expect(useAuthStore.getState().role).toBe('unknown');
      expect(useAuthStore.getState().roleError).toBe(false);
      expect(useAuthStore.getState().isLoading).toBe(false);
    });

    it('ignores a pending profile lookup rejection when the user signs out before it rejects', async () => {
      let rejectProfile!: (error: Error) => void;
      mockMaybeSingle.mockReturnValueOnce(
        new Promise((_resolve, reject) => {
          rejectProfile = reject;
        }),
      );

      useAuthStore.getState().setSession(
        makeTestSession({
          id: 'slow-error-user',
          email: 'slow-error@test.com',
          app_metadata: {},
          user_metadata: {},
        }),
      );

      useAuthStore.getState().setSession(null);
      rejectProfile(new Error('Network failed after sign-out'));

      await vi.waitFor(() => {
        expect(useAuthStore.getState().isLoading).toBe(false);
      });

      expect(useAuthStore.getState().session).toBeNull();
      expect(useAuthStore.getState().role).toBe('unknown');
      expect(useAuthStore.getState().roleError).toBe(false);
      expect(useAuthStore.getState().isLoading).toBe(false);
    });

    it('ignores an old profile lookup when a different user signs in before it resolves', async () => {
      let resolveProfile!: (value: { data: { role: string }; error: null }) => void;
      mockMaybeSingle.mockReturnValueOnce(
        new Promise((resolve) => {
          resolveProfile = resolve;
        }),
      );

      useAuthStore.getState().setSession(
        makeTestSession({
          id: 'old-user',
          email: 'old@test.com',
          app_metadata: {},
          user_metadata: {},
        }),
      );

      const newSession = makeTestSession({
        id: 'new-metadata-user',
        email: 'new@test.com',
        app_metadata: { role: 'admin' },
        user_metadata: {},
      }, 'admin');
      useAuthStore.getState().setSession(newSession);
      resolveProfile({ data: { role: 'member' }, error: null });

      await vi.waitFor(() => {
        expect(useAuthStore.getState().isLoading).toBe(false);
      });

      expect(useAuthStore.getState().session).toBe(newSession);
      expect(useAuthStore.getState().role).toBe('admin');
      expect(useAuthStore.getState().roleError).toBe(false);
      expect(useAuthStore.getState().isLoading).toBe(false);
    });
  });

  describe('retryRoleResolution', () => {
    it('re-queries profiles table when retried', async () => {
      // Set up session without metadata, first query fails
      mockMaybeSingle.mockResolvedValueOnce({
        data: null,
        error: new Error('DB error'),
      });

      useAuthStore.getState().setSession(
        makeTestSession({
          id: 'retry-user',
          email: 'retry@test.com',
          app_metadata: {},
          user_metadata: {},
        }),
      );

      await vi.waitFor(() => {
        expect(useAuthStore.getState().roleError).toBe(true);
      });

      // Now retry with success
      mockMaybeSingle.mockResolvedValueOnce({ data: { role: 'admin' }, error: null });
      useAuthStore.getState().retryRoleResolution();

      await vi.waitFor(() => {
        expect(useAuthStore.getState().role).toBe('admin');
      });
      expect(useAuthStore.getState().roleError).toBe(false);
      expect(useAuthStore.getState().isLoading).toBe(false);
    });

    it('does nothing when no session exists', () => {
      useAuthStore.getState().reset();
      vi.clearAllMocks();
      useAuthStore.getState().retryRoleResolution();
      expect(mockFrom).not.toHaveBeenCalled();
    });
  });
});
