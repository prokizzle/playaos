import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { supabaseMock, loggerMock, authStoreMock } = vi.hoisted(() => {
  let authStateChangeCb: ((event: string, session: unknown) => void) | null = null;

  const subscription = { unsubscribe: vi.fn() };

  const supabaseMock = {
    auth: {
      getSession: vi.fn(),
      onAuthStateChange: vi.fn().mockImplementation((cb) => {
        authStateChangeCb = cb;
        return { data: { subscription } };
      }),
      __triggerAuthChange: (event: string, session: unknown) => {
        authStateChangeCb?.(event, session);
      },
      __subscription: subscription,
    },
  };

  const loggerMock = { captureException: vi.fn() };

  const setSession = vi.fn();
  const authStoreMock = vi.fn().mockImplementation((selector: (s: { setSession: typeof setSession }) => unknown) =>
    selector({ setSession }),
  );

  return { supabaseMock, loggerMock, authStoreMock, setSession };
});

vi.mock('@/lib/supabase', () => ({ supabase: supabaseMock }));
vi.mock('@/lib/logger', () => ({ logger: loggerMock }));
vi.mock('@/stores/auth-store', () => ({ useAuthStore: authStoreMock }));

import { useAuthSession } from '@/hooks/use-auth-session';

const { setSession } = vi.hoisted(() => ({ setSession: vi.fn() }));

// override authStoreMock to use the exported setSession
beforeEach(() => {
  vi.clearAllMocks();
  authStoreMock.mockImplementation((selector: (s: { setSession: typeof setSession }) => unknown) =>
    selector({ setSession }),
  );
  supabaseMock.auth.getSession.mockResolvedValue({ data: { session: null } });
});

describe('useAuthSession', () => {
  it('calls getSession on mount and passes session to setSession', async () => {
    const session = { user: { id: 'u1' } };
    supabaseMock.auth.getSession.mockResolvedValue({ data: { session } });

    renderHook(() => useAuthSession());

    await vi.waitFor(() => {
      expect(setSession).toHaveBeenCalledWith(session);
    });
  });

  it('calls setSession(null) when getSession resolves with null', async () => {
    supabaseMock.auth.getSession.mockResolvedValue({ data: { session: null } });

    renderHook(() => useAuthSession());

    await vi.waitFor(() => {
      expect(setSession).toHaveBeenCalledWith(null);
    });
  });

  it('calls setSession(null) and logs when getSession rejects', async () => {
    const err = new Error('network');
    supabaseMock.auth.getSession.mockRejectedValue(err);

    renderHook(() => useAuthSession());

    await vi.waitFor(() => {
      expect(setSession).toHaveBeenCalledWith(null);
      expect(loggerMock.captureException).toHaveBeenCalledWith(err, {
        context: 'initial-session-restore',
      });
    });
  });

  it('forwards auth state changes to setSession', async () => {
    renderHook(() => useAuthSession());

    const newSession = { user: { id: 'u2' } };
    supabaseMock.auth.__triggerAuthChange('SIGNED_IN', newSession);

    expect(setSession).toHaveBeenCalledWith(newSession);
  });

  it('unsubscribes on unmount', () => {
    const { unmount } = renderHook(() => useAuthSession());
    unmount();
    expect(supabaseMock.auth.__subscription.unsubscribe).toHaveBeenCalled();
  });
});
