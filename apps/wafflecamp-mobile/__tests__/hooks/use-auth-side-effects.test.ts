import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
const { syncPushTokenMock, setPushTokenSessionMock } = vi.hoisted(() => ({ syncPushTokenMock: vi.fn(), setPushTokenSessionMock: vi.fn() }));
vi.mock('@/lib/push-notifications', () => ({ syncPushToken: syncPushTokenMock, setPushTokenSession: setPushTokenSessionMock }));
import { useAuthSideEffects } from '@/hooks/use-auth-side-effects';
const SESSION = { user: { id: 'u1' } } as Parameters<typeof useAuthSideEffects>[0]['session'] & {};
beforeEach(() => vi.clearAllMocks());
describe('useAuthSideEffects', () => {
  it('waits for session loading to finish', () => {
    renderHook(() => useAuthSideEffects({ session: SESSION, isLoading: true }));
    expect(syncPushTokenMock).not.toHaveBeenCalled();
  });
  it('still registers push after sign-in', () => {
    renderHook(() => useAuthSideEffects({ session: SESSION, isLoading: false }));
    expect(syncPushTokenMock).toHaveBeenCalledWith('u1');
  });
  it('does not register without a session', () => {
    renderHook(() => useAuthSideEffects({ session: null, isLoading: false }));
    expect(syncPushTokenMock).not.toHaveBeenCalled();
  });
});

it('does not restart token registration for a refreshed session with the same user', () => {
  const { rerender } = renderHook(({ session }) => useAuthSideEffects({ session, isLoading: false }), { initialProps: { session: SESSION } });
  rerender({ session: { ...SESSION } });
  expect(syncPushTokenMock).toHaveBeenCalledOnce();
});
